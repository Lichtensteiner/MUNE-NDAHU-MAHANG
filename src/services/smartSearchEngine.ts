import type {
  AIKnowledgeItem,
  MediaItem,
  SiteContentItem,
  TempleEvent,
} from '../types/domain';
import { sanitizeMediaOrLocalUrl } from './cmsPublicService';
import { richTextToPlainText } from '../utils/richText';

export type SmartSearchSourceType =
  | 'media_photo'
  | 'media_video'
  | 'event'
  | 'publication'
  | 'news'
  | 'knowledge'
  | 'page';

export interface SmartSearchIntent {
  rawQuery: string;
  normalizedQuery: string;
  keywords: string[];
  contentTypes: SmartSearchSourceType[];
  recencyRequested: boolean;
  targetSourceLabel: string;
}

export interface SmartSearchResult {
  id: string;
  title: string;
  description: string;
  thumbnailUrl?: string | null;
  category: string;
  date?: string | null;
  route: string;
  sourceType: SmartSearchSourceType;
  score: number;
}

export interface StaticInstitutionalPage {
  id: string;
  title: string;
  description: string;
  category: string;
  route: string;
  keywords: string[];
}

export interface AuthorizedSearchCorpus {
  photos?: MediaItem[];
  videos?: MediaItem[];
  contents?: SiteContentItem[];
  events?: TempleEvent[];
  knowledge?: AIKnowledgeItem[];
  staticPages?: StaticInstitutionalPage[];
}

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l',
  'et', 'ou', 'en', 'au', 'aux', 'pour', 'par', 'sur', 'avec', 'dans',
  'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'vos', 'nos', 'son', 'sa', 'ses',
  'qui', 'que', 'quoi', 'ou', 'comment', 'quand', 'est', 'sont', 'etre', 'avoir',
  'je', 'tu', 'il', 'elle', 'nous', 'vous', 'ils', 'elles', 'me', 'te', 'se',
  'cherche', 'recherche', 'trouver', 'trouve', 'trouves', 'voir', 'montre', 'montrer',
  'donne', 'donner', 'parle', 'parler', 'savoir', 'infos', 'info', 'plus', 'tout',
  'tous', 'toutes', 'aussi', 'entre', 'sans', 'chez', 'vers', 'y', 'a', 'faire',
  'existe', 't-il', 't il', 'peux', 'puis', 'avez', 'vous', 'sur', 'site',
]);

const RECENCY_WORDS = new Set([
  'dernier', 'derniere', 'dernieres', 'derniers', 'recent', 'recente', 'recentes',
  'recents', 'actuel', 'actuelle', 'nouveau', 'nouvelle', 'nouveaux', 'nouvelles',
  'prochain', 'prochaine', 'prochains', 'prochaines', 'bientot', 'avenir', 'aujourd',
  'aujourdhui', '2026', '2025',
]);

export const FRENCH_SYNONYM_GROUPS: string[][] = [
  ['photo', 'photos', 'photographie', 'photographies', 'image', 'images', 'cliche', 'cliches', 'galerie', 'mediatheque', 'album'],
  ['video', 'videos', 'film', 'films', 'clip', 'clips', 'sequence', 'audiovisuel', 'multimedia'],
  ['evenement', 'evenements', 'ceremonie', 'ceremonies', 'rencontre', 'rencontres', 'agenda', 'calendrier', 'programme', 'date', 'dates'],
  ['harpe', 'ngombi', 'musique', 'instrument', 'instruments', 'chant', 'chants', 'patrimoine', 'culture', 'tradition', 'bwiti'],
  ['actualite', 'actualites', 'nouvelle', 'nouvelles', 'annonce', 'annonces', 'communique', 'communiques', 'publication', 'publications', 'article', 'articles', 'texte', 'textes'],
  ['temple', 'sanctuaire', 'ntoum', 'gabon', 'lieu', 'lieux', 'adresse', 'acces', 'itineraire', 'localisation', 'carte', 'plan', 'visite', 'visiter'],
  ['papa', 'eli', 'responsable', 'guide', 'autorite', 'fondateur', 'spirituel', 'parcours'],
  ['consultation', 'consulter', 'accompagnement', 'rdv', 'rendez', 'rendezvous', 'demarche', 'etranger', 'voyage', 'pratique', 'pratiques', 'contact', 'contacter'],
  ['reglement', 'confidentialite', 'loi', 'rgpd', 'apdpvp', 'securite', 'donnees', 'charte', 'conditions', 'mentions', 'legales', 'ethique'],
  ['service', 'services', 'activite', 'activites', 'mission', 'valeurs', 'histoire', 'lignee', 'enseignement', 'enseignements', 'iboga'],
  ['faq', 'question', 'questions', 'aide', 'faq', 'reponse', 'reponses'],
];

const MEDIA_PHOTO_HINTS = new Set(['photo', 'photos', 'photographie', 'photographies', 'image', 'images', 'cliche', 'galerie', 'album']);
const MEDIA_VIDEO_HINTS = new Set(['video', 'videos', 'film', 'films', 'clip', 'sequence', 'audiovisuel']);
const EVENT_HINTS = new Set(['evenement', 'evenements', 'ceremonie', 'ceremonies', 'rencontre', 'calendrier', 'agenda', 'programme', 'prochain', 'prochaine', 'date', 'dates']);
const NEWS_HINTS = new Set(['actualite', 'actualites', 'annonce', 'annonces', 'communique', 'nouvelle', 'nouvelles']);
const PUBLICATION_HINTS = new Set(['publication', 'publications', 'article', 'articles', 'texte', 'textes', 'archive', 'archives', 'document', 'documents']);
const KNOWLEDGE_HINTS = new Set(['histoire', 'tradition', 'mission', 'valeur', 'valeurs', 'reglement', 'confidentialite', 'apdpvp', 'loi', 'faq', 'harpe', 'ngombi', 'bwiti', 'iboga', 'papa', 'eli', 'temple', 'ntoum']);

export const STATIC_INSTITUTIONAL_PAGES: StaticInstitutionalPage[] = [
  {
    id: 'page-temple',
    title: 'Présentation du temple MUNE NDAHU MAHANG',
    description: 'Découvrir le sanctuaire de Ntoum (Zone d’Estuaire, Gabon), son architecture et son cadre d’accueil institutionnel.',
    category: 'Le Temple',
    route: '/temple',
    keywords: ['temple', 'sanctuaire', 'ntoum', 'gabon', 'presentation', 'lieu', 'accueil', 'architecture'],
  },
  {
    id: 'page-tradition',
    title: 'Histoire et tradition',
    description: 'Repères historiques, lignée culturelle gabonaise et enseignements traditionnels validés par le C.I.T.R.A.G.',
    category: 'Tradition',
    route: '/tradition',
    keywords: ['histoire', 'tradition', 'bwiti', 'lignee', 'harpe', 'ngombi', 'patrimoine', 'culture', 'enseignement'],
  },
  {
    id: 'page-papa-eli',
    title: 'Responsable spirituel Papa Eli',
    description: 'Parcours officiel, rôle et autorité spirituelle du responsable de MUNE NDAHU MAHANG – C.I.T.R.A.G.',
    category: 'Autorité spirituelle',
    route: '/papa-eli',
    keywords: ['papa', 'eli', 'responsable', 'spirituel', 'guide', 'autorite', 'parcours'],
  },
  {
    id: 'page-mission',
    title: 'Notre mission et nos valeurs',
    description: 'Éthique, respect de la tradition, confidentialité et cadre institutionnel transparent (aucune vente d’iboga).',
    category: 'Institution',
    route: '/mission',
    keywords: ['mission', 'valeurs', 'ethique', 'iboga', 'charte', 'transparence', 'unite', 'partager'],
  },
  {
    id: 'page-activites',
    title: 'Activités du temple',
    description: 'Rencontres communautaires, vie du temple et programme officiel validé par la direction.',
    category: 'Activités',
    route: '/activites',
    keywords: ['activites', 'activite', 'programme', 'communaute', 'rencontre', 'ceremonie'],
  },
  {
    id: 'page-comment-consulter',
    title: 'Accompagnement et consultations',
    description: 'Démarche encadrée pour solliciter un rendez-vous ou un accompagnement en présentiel à Ntoum ou à distance.',
    category: 'Accompagnement',
    route: '/comment-consulter',
    keywords: ['consultation', 'consulter', 'accompagnement', 'rendez-vous', 'rdv', 'demarche', 'visioconference'],
  },
  {
    id: 'page-visiteurs-etranger',
    title: 'Informations pratiques & visiteurs étrangers',
    description: 'Préparer sa venue à Ntoum depuis l’étranger, accueil et recommandations pratiques.',
    category: 'Pratique',
    route: '/visiteurs-etranger',
    keywords: ['etranger', 'voyage', 'visiteur', 'visiteurs', 'pratique', 'venue', 'ntoum', 'accueil'],
  },
  {
    id: 'page-services',
    title: 'Services autorisés et validés',
    description: 'Liste officielle des services soumis à validation humaine rigoureuse de Papa Eli.',
    category: 'Services',
    route: '/services',
    keywords: ['services', 'service', 'autorises', 'valides', 'prestation', 'prestations'],
  },
  {
    id: 'page-galerie',
    title: 'Galerie photographique officielle',
    description: 'Photographies autorisées du sanctuaire, des paysages de Ntoum et de la vie du temple.',
    category: 'Médiathèque',
    route: '/galerie',
    keywords: ['galerie', 'photo', 'photos', 'photographie', 'photographies', 'images', 'image', 'mediatheque'],
  },
  {
    id: 'page-videos',
    title: 'Vidéos officielles',
    description: 'Séquences audiovisuelles publiées et validées par MUNE NDAHU MAHANG.',
    category: 'Médiathèque',
    route: '/videos',
    keywords: ['video', 'videos', 'film', 'clip', 'mediatheque', 'audiovisuel'],
  },
  {
    id: 'page-publications',
    title: 'Publications institutionnelles',
    description: 'Textes officiels, archives documentaires et publications validées du C.I.T.R.A.G.',
    category: 'Médiathèque',
    route: '/publications',
    keywords: ['publication', 'publications', 'article', 'texte', 'archive', 'archives', 'document'],
  },
  {
    id: 'page-actualites',
    title: 'Actualités du temple',
    description: 'Informations récentes et vie institutionnelle de MUNE NDAHU MAHANG.',
    category: 'Actualités',
    route: '/actualites',
    keywords: ['actualite', 'actualites', 'nouvelles', 'recent', 'recentes', 'vie', 'temple'],
  },
  {
    id: 'page-calendrier',
    title: 'Calendrier officiel',
    description: 'Dates programmées et rencontres officielles validées du sanctuaire.',
    category: 'Événements',
    route: '/calendrier',
    keywords: ['calendrier', 'date', 'dates', 'agenda', 'programme', 'ceremonie'],
  },
  {
    id: 'page-evenements',
    title: 'Événements à venir',
    description: 'Rencontres ouvertes au public et modalités d’inscription aux événements.',
    category: 'Événements',
    route: '/evenements',
    keywords: ['evenement', 'evenements', 'ceremonie', 'ceremonies', 'inscription', 'prochain', 'prochains'],
  },
  {
    id: 'page-annonces',
    title: 'Annonces officielles',
    description: 'Communications et communiqués officiels publiés par le temple.',
    category: 'Annonces',
    route: '/annonces',
    keywords: ['annonce', 'annonces', 'communique', 'communiques', 'communication'],
  },
  {
    id: 'page-contact',
    title: 'Contact & Localisation (Ntoum, Gabon)',
    description: 'Coordonnées officielles, formulaire de contact et accès vers MUNE NDAHU MAHANG à Ntoum.',
    category: 'Contact',
    route: '/contact',
    keywords: ['contact', 'contacter', 'adresse', 'itineraire', 'localisation', 'telephone', 'ntoum', 'plan', 'carte'],
  },
  {
    id: 'page-faq',
    title: 'Questions fréquentes (FAQ)',
    description: 'Réponses officielles aux questions courantes sur le temple, les visites et les comptes membres.',
    category: 'Aide',
    route: '/faq',
    keywords: ['faq', 'question', 'questions', 'reponse', 'aide', 'comment'],
  },
  {
    id: 'page-privacy',
    title: 'Politique de confidentialité (APDPVP)',
    description: 'Protection des données personnelles conformément à la Loi gabonaise n°025/2023 (APDPVP).',
    category: 'Légal',
    route: '/politique-confidentialite',
    keywords: ['confidentialite', 'politique', 'donnees', 'rgpd', 'apdpvp', 'loi', '025', '2023', 'vie', 'privee', 'securite'],
  },
  {
    id: 'page-terms',
    title: 'Conditions d’utilisation',
    description: 'Règles d’usage de la plateforme numérique MUNE NDAHU MAHANG – C.I.T.R.A.G.',
    category: 'Légal',
    route: '/conditions-utilisation',
    keywords: ['conditions', 'utilisation', 'reglement', 'regles', 'charte'],
  },
  {
    id: 'page-legal',
    title: 'Mentions légales',
    description: 'Informations éditoriales et cadre légal de l’institution C.I.T.R.A.G.',
    category: 'Légal',
    route: '/mentions-legales',
    keywords: ['mentions', 'legales', 'legal', 'editeur', 'institution'],
  },
];

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`-]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

function expandSynonyms(keyword: string): string[] {
  const expanded = new Set<string>([keyword]);
  for (const group of FRENCH_SYNONYM_GROUPS) {
    const matchesGroup = group.some((word) => {
      if (word === keyword) return true;
      if (keyword.length >= 5 && word.length >= 5) {
        return levenshteinDistance(keyword, word) <= (keyword.length >= 7 ? 2 : 1);
      }
      return false;
    });
    if (matchesGroup) {
      for (const word of group) expanded.add(word);
    }
  }
  return Array.from(expanded);
}

function tokenMatchesWithTypo(queryToken: string, targetToken: string): boolean {
  if (!queryToken || !targetToken) return false;
  if (targetToken === queryToken) return true;
  if (queryToken.length >= 4 && (targetToken.includes(queryToken) || queryToken.includes(targetToken))) {
    return true;
  }
  if (queryToken.length >= 5 && targetToken.length >= 5) {
    const maxDist = queryToken.length >= 8 ? 2 : 1;
    if (levenshteinDistance(queryToken, targetToken) <= maxDist) return true;
  }
  return false;
}

const SOURCE_TYPE_LABELS: Record<SmartSearchSourceType, string> = {
  media_photo: 'Photographies',
  media_video: 'Vidéos',
  event: 'Événements',
  publication: 'Publications',
  news: 'Actualités',
  knowledge: 'Informations officielles',
  page: 'Pages du site',
};

export function parseSearchIntent(rawQuery: string): SmartSearchIntent {
  const normalizedQuery = normalizeSearchText(rawQuery);
  const rawTokens = normalizedQuery ? normalizedQuery.split(' ') : [];

  let recencyRequested = false;
  const keywords: string[] = [];

  for (const tok of rawTokens) {
    if (!tok || tok.length < 2) continue;
    if (RECENCY_WORDS.has(tok)) {
      recencyRequested = true;
    }
    if (!STOP_WORDS.has(tok) && !keywords.includes(tok)) {
      keywords.push(tok);
    }
  }

  const expandedAll = new Set<string>();
  for (const kw of keywords) {
    for (const syn of expandSynonyms(kw)) expandedAll.add(syn);
  }

  const contentTypes: SmartSearchSourceType[] = [];
  const hasAny = (set: Set<string>) =>
    Array.from(expandedAll).some((tok) => set.has(tok));

  if (hasAny(MEDIA_PHOTO_HINTS)) contentTypes.push('media_photo');
  if (hasAny(MEDIA_VIDEO_HINTS)) contentTypes.push('media_video');
  if (hasAny(EVENT_HINTS)) contentTypes.push('event');
  if (hasAny(NEWS_HINTS)) contentTypes.push('news');
  if (hasAny(PUBLICATION_HINTS)) contentTypes.push('publication');
  if (hasAny(KNOWLEDGE_HINTS)) contentTypes.push('knowledge');

  const targetSourceLabel =
    contentTypes.length > 0
      ? contentTypes.slice(0, 2).map((t) => SOURCE_TYPE_LABELS[t]).join(' · ')
      : 'Toutes sources publiques';

  return {
    rawQuery: rawQuery.trim(),
    normalizedQuery,
    keywords,
    contentTypes,
    recencyRequested,
    targetSourceLabel,
  };
}

function truncateText(text: string, maxLen = 170): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

function scoreCandidate(
  intent: SmartSearchIntent,
  sourceType: SmartSearchSourceType,
  title: string,
  body: string,
  category: string,
  dateIso?: string | null,
  extraKeywords: string[] = []
): number {
  if (intent.keywords.length === 0) return 0;

  const normTitle = normalizeSearchText(title);
  const normBody = normalizeSearchText(`${body} ${category} ${extraKeywords.join(' ')}`);
  const titleTokens = normTitle.split(' ').filter(Boolean);
  const bodyTokens = normBody.split(' ').filter(Boolean);

  let score = 0;

  // Phrase complète exacte
  if (intent.normalizedQuery.length >= 4 && normTitle.includes(intent.normalizedQuery)) {
    score += 35;
  } else if (intent.normalizedQuery.length >= 4 && normBody.includes(intent.normalizedQuery)) {
    score += 20;
  }

  for (const kw of intent.keywords) {
    if (RECENCY_WORDS.has(kw) && intent.keywords.length > 1) {
      continue;
    }

    const syns = expandSynonyms(kw);
    let bestKwScore = 0;

    for (const term of syns) {
      const isDirect = term === kw;
      if (titleTokens.some((tok) => tokenMatchesWithTypo(term, tok))) {
        bestKwScore = Math.max(bestKwScore, isDirect ? 18 : 11);
      } else if (bodyTokens.some((tok) => tokenMatchesWithTypo(term, tok))) {
        bestKwScore = Math.max(bestKwScore, isDirect ? 9 : 5);
      }
    }
    score += bestKwScore;
  }

  if (score === 0) {
    // Si l'utilisateur demande uniquement un type de contenu (ex: "les dernières photos")
    if (intent.contentTypes.includes(sourceType)) {
      score = 6;
    } else {
      return 0;
    }
  }

  // Bonus fort si le type de source correspond à l'intention détectée
  if (intent.contentTypes.includes(sourceType)) {
    score += 12;
  }

  // Bonus de fraîcheur si l'utilisateur demande du récent / dernier
  if (intent.recencyRequested && dateIso) {
    const ts = new Date(dateIso).getTime();
    if (Number.isFinite(ts)) {
      const daysAgo = Math.max(0, (Date.now() - ts) / (1000 * 60 * 60 * 24));
      if (daysAgo <= 30) score += 8;
      else if (daysAgo <= 90) score += 5;
      else if (daysAgo <= 365) score += 2;
    }
  }

  return score;
}

const MEDIA_CAT_LABEL: Record<string, string> = {
  vie_temple: 'Vie du temple',
  ceremonies_evenements: 'Cérémonies & événements',
  activites_communautaires: 'Activités communautaires',
  culture_traditions: 'Culture & traditions',
  actualites: 'Actualités',
  galerie_photo: 'Galerie photo',
  archives: 'Archives',
};

const CONTENT_CAT_LABEL: Record<string, string> = {
  news: 'Actualité',
  announcement: 'Annonce officielle',
  publication: 'Publication',
  service: 'Service autorisé',
  faq: 'Question fréquente',
  page_section: 'Contenu institutionnel',
};

const CONTENT_ROUTE_MAP: Record<string, string> = {
  news: '/actualites',
  announcement: '/annonces',
  publication: '/publications',
  service: '/services',
  faq: '/faq',
  page_section: '/temple',
};

export function searchAuthorizedCorpus(
  rawQuery: string,
  corpus: AuthorizedSearchCorpus,
  limit = 12
): { intent: SmartSearchIntent; results: SmartSearchResult[] } {
  const intent = parseSearchIntent(rawQuery);
  const results: SmartSearchResult[] = [];
  const nowMs = Date.now();

  if (!intent.normalizedQuery) {
    return { intent, results: [] };
  }

  const isPublishedAndLive = (status?: string | null, publishedAt?: string | null) => {
    if (status && status !== 'published') return false;
    if (publishedAt) {
      const ts = new Date(publishedAt).getTime();
      if (Number.isFinite(ts) && ts > nowMs) return false;
    }
    return true;
  };

  // 1. Photographies publiques autorisées
  for (const photo of corpus.photos ?? []) {
    if (photo.media_type !== 'photo') continue;
    if (!isPublishedAndLive(photo.status, photo.published_at)) continue;
    const safeUrl = sanitizeMediaOrLocalUrl(photo.thumbnail_url || photo.media_url);
    const catLabel = MEDIA_CAT_LABEL[photo.category ?? ''] ?? 'Galerie photographique';
    const plainDesc = photo.description_html
      ? richTextToPlainText(photo.description_html)
      : (photo.description || photo.subtitle || photo.alt_text || '');
    const score = scoreCandidate(
      intent,
      'media_photo',
      photo.title,
      `${plainDesc} ${photo.alt_text ?? ''}`,
      catLabel,
      photo.published_at ?? photo.created_at,
      ['photo', 'photographie', 'image', 'galerie']
    );
    if (score > 0) {
      results.push({
        id: `photo-${photo.id}`,
        title: photo.title,
        description: truncateText(plainDesc || 'Photographie officielle de la médiathèque du temple.'),
        thumbnailUrl: safeUrl,
        category: catLabel,
        date: photo.published_at ?? photo.created_at,
        route: '/galerie',
        sourceType: 'media_photo',
        score,
      });
    }
  }

  // 2. Vidéos publiques autorisées
  for (const video of corpus.videos ?? []) {
    if (video.media_type !== 'video') continue;
    if (!isPublishedAndLive(video.status, video.published_at)) continue;
    const safeThumb = sanitizeMediaOrLocalUrl(video.thumbnail_url);
    const catLabel = MEDIA_CAT_LABEL[video.category ?? ''] ?? 'Vidéos';
    const plainDesc = video.description_html
      ? richTextToPlainText(video.description_html)
      : (video.description || video.subtitle || '');
    const score = scoreCandidate(
      intent,
      'media_video',
      video.title,
      plainDesc,
      catLabel,
      video.published_at ?? video.created_at,
      ['video', 'film', 'audiovisuel']
    );
    if (score > 0) {
      results.push({
        id: `video-${video.id}`,
        title: video.title,
        description: truncateText(plainDesc || 'Vidéo officielle autorisée de MUNE NDAHU MAHANG.'),
        thumbnailUrl: safeThumb,
        category: catLabel,
        date: video.published_at ?? video.created_at,
        route: '/videos',
        sourceType: 'media_video',
        score,
      });
    }
  }

  // 3. Contenus publics (actualités, publications, annonces, services, FAQ)
  for (const item of corpus.contents ?? []) {
    if (!isPublishedAndLive(item.status, item.published_at)) continue;
    const sourceType: SmartSearchSourceType =
      item.category === 'news' || item.category === 'announcement' ? 'news' : 'publication';
    const catLabel = CONTENT_CAT_LABEL[item.category] ?? 'Publication';
    const safeImg = sanitizeMediaOrLocalUrl(item.image_url);
    const score = scoreCandidate(
      intent,
      sourceType,
      item.title,
      `${item.subtitle ?? ''} ${item.body ?? ''}`,
      catLabel,
      item.published_at ?? item.created_at,
      [item.category]
    );
    if (score > 0) {
      results.push({
        id: `content-${item.id}`,
        title: item.title,
        description: truncateText(item.subtitle || item.body || 'Publication officielle du temple.'),
        thumbnailUrl: safeImg,
        category: catLabel,
        date: item.published_at ?? item.created_at,
        route: CONTENT_ROUTE_MAP[item.category] ?? '/publications',
        sourceType,
        score,
      });
    }
  }

  // 4. Événements publiés
  for (const ev of corpus.events ?? []) {
    if (ev.status !== 'published') continue;
    const score = scoreCandidate(
      intent,
      'event',
      ev.title,
      `${ev.description ?? ''} ${ev.location ?? ''}`,
      'Événement',
      ev.event_date,
      ['evenement', 'ceremonie', 'calendrier', 'agenda']
    );
    if (score > 0) {
      results.push({
        id: `event-${ev.id}`,
        title: ev.title,
        description: truncateText(ev.description || `Événement officiel à ${ev.location || 'Ntoum'}.`),
        thumbnailUrl: null,
        category: 'Événement officiel',
        date: ev.event_date,
        route: '/evenements',
        sourceType: 'event',
        score,
      });
    }
  }

  // 5. Base de connaissances publique validée & NON sensible culturellement
  for (const kb of corpus.knowledge ?? []) {
    if (!kb.is_public || !kb.is_validated || kb.is_sensitive_cultural) continue;
    const safeRoute =
      kb.source_url && kb.source_url.startsWith('/') && !kb.source_url.startsWith('//')
        ? kb.source_url
        : '/temple';
    const score = scoreCandidate(
      intent,
      'knowledge',
      kb.title,
      kb.content,
      kb.category,
      kb.validated_at ?? kb.updated_at,
      [kb.category, 'officiel', 'information']
    );
    if (score > 0) {
      results.push({
        id: `kb-${kb.id}`,
        title: kb.title,
        description: truncateText(kb.content),
        thumbnailUrl: null,
        category: 'Information officielle',
        date: kb.validated_at ?? kb.updated_at,
        route: safeRoute,
        sourceType: 'knowledge',
        score,
      });
    }
  }

  // 6. Pages institutionnelles publiques
  for (const page of corpus.staticPages ?? STATIC_INSTITUTIONAL_PAGES) {
    const score = scoreCandidate(
      intent,
      'page',
      page.title,
      page.description,
      page.category,
      null,
      page.keywords
    );
    if (score > 0) {
      results.push({
        id: page.id,
        title: page.title,
        description: page.description,
        thumbnailUrl: null,
        category: page.category,
        date: null,
        route: page.route,
        sourceType: 'page',
        score,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const da = a.date ? new Date(a.date).getTime() : 0;
    const db = b.date ? new Date(b.date).getTime() : 0;
    return db - da;
  });

  return {
    intent,
    results: results.slice(0, limit),
  };
}
