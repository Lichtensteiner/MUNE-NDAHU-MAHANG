export interface AnalysisPoint {
  id: string;
  category: 'Contradiction' | 'Sécurité & Éthique' | 'Performance Gabon' | 'Amélioration technique';
  title: string;
  observation: string;
  resolution: string;
  impact: string;
}

export interface PapaEliValidationItem {
  id: number;
  title: string;
  section: string;
  detail: string;
  status: 'À valider' | 'En attente de texte' | 'À cadrer juridiquement';
}

export const ANALYSIS_POINTS: AnalysisPoint[] = [
  {
    id: 'ana-1',
    category: 'Contradiction',
    title: 'Cumul Client + Patient vs Isolation stricte des dossiers',
    observation:
      'La section 3.3 permet à une personne d’être simultanément Client et Patient, tandis que la section 3.4 et la section 13.1 interdisent à l’administrateur technique de consulter les dossiers patients.',
    resolution:
      'Dissocier le compte unique (auth.users + profiles) des rôles granulaires dans user_roles. L’accès aux tables patient_records, consultation_results, patient_documents et private_messages est vérifié en base par RLS via une fonction PostgreSQL SECURITY DEFINER contrôlant l’habilitation nominative.',
    impact: 'Un administrateur technique gère les comptes et paiements sans jamais pouvoir lire un dossier confidentiel.',
  },
  {
    id: 'ana-2',
    category: 'Contradiction',
    title: 'Paiements Mobile Money automatisés vs Espèces manuelles',
    observation:
      'La section 8 exige une confirmation exclusive par mécanismes officiels du prestataire (webhooks) tout en intégrant le règlement en espèces enregistré par un administrateur.',
    resolution:
      'Créer deux circuits distincts dans la table payments : un circuit numérique (Airtel Money, Moov Money, CB) validé uniquement par Edge Function après vérification HMAC du webhook prestataire, et un circuit présentiel (cash_admin_recorded) exigeant la signature de l’administrateur habilité et générant une trace immuable dans access_audit_logs.',
    impact: 'Traçabilité comptable totale sans fausse confirmation côté frontend.',
  },
  {
    id: 'ana-3',
    category: 'Performance Gabon',
    title: 'Connexions mobiles lentes à Ntoum vs Visioconférence & Galerie',
    observation:
      'Les sections 6, 7 et 11.2 combinent visioconférence WebRTC, galerie photo/vidéo et nécessité de fluidité sur réseau mobile gabonais parfois contraint.',
    resolution:
      'Découpage du bundle React par routes (code-splitting), chargement différé des médias en format WebP léger, lecteur vidéo à la demande sans lecture automatique, et activation native du mode « Audio uniquement » et de la reconnexion automatique dans le module Daily/Jitsi.',
    impact: 'Chargement initial léger (< 150 Ko gzip) et maintien de la consultation même en 3G instable.',
  },
  {
    id: 'ana-4',
    category: 'Sécurité & Éthique',
    title: 'Conformité APDPVP (Gabon), majorité et cadre réglementaire Iboga',
    observation:
      'La section 15 impose l’absence de promesse de guérison, aucune vente/expédition d’iboga, la réservation des comptes patients aux majeurs et la conformité avec l’APDPVP au Gabon.',
    resolution:
      'Intégrer une attestation de majorité (18+) et un consentement explicite APDPVP horodaté à l’inscription patient, afficher une mention légale claire (« ne remplace pas un avis médical ») sur les questionnaires et consultations, et conserver les pièces confidentielles dans un bucket privé à URLs signées courtes (120 secondes).',
    impact: 'Protection juridique du temple, de Papa Eli et des consultants.',
  },
  {
    id: 'ana-5',
    category: 'Contradiction',
    title: 'Supabase Realtime vs Confidentialité des dossiers patients',
    observation:
      'La section 11.3.E demande le temps réel pour les tableaux de bord et les échanges privés tout en proscrivant toute exposition publique des dossiers patients.',
    resolution:
      'Interdire toute diffusion Postgres Changes publique sur les tables médicales/privées. Utiliser exclusivement des canaux Realtime privés (Broadcast/Presence authentifiés) ou des notifications sans contenu sensible (« Nouveau message confidentiel disponible ») déclenchant une lecture sécurisée via RLS.',
    impact: 'Réactivité en temps réel sans aucune fuite de données sur le réseau.',
  },
  {
    id: 'ana-6',
    category: 'Amélioration technique',
    title: 'Workflow de validation traditionnelle avant publication',
    observation:
      'Les sections 2, 4 et 15 précisent qu’aucun secret initiatique, bain de médecine/attirance ni contenu non validé par Papa Eli ne doit être publié.',
    resolution:
      'Ajouter sur les tables posts, gallery_media et pages éditoriales un statut de publication strict (draft → pending_validation → approved_by_spiritual_lead → published) empêchant au niveau SQL/RLS qu’un brouillon ou un contenu non approuvé par Papa Eli soit visible publiquement.',
    impact: 'Gouvernance éditoriale et spirituelle verrouillée techniquement.',
  },
  {
    id: 'ana-7',
    category: 'Amélioration technique',
    title: 'Idempotence des paiements & Journal d’audit immuable',
    observation:
      'Les réseaux mobiles peuvent renvoyer plusieurs fois un webhook de paiement ou subir une coupure pendant la transaction.',
    resolution:
      'Utiliser une clé d’idempotence unique par transaction dans payment_events, verrouiller les transitions d’état côté PostgreSQL et journaliser chaque lecture de dossier patient ou remboursement dans access_audit_logs (append-only, aucune suppression autorisée).',
    impact: 'Zéro double facturation et audit complet de tous les accès sensibles.',
  },
];

export const PAPA_ELI_VALIDATION_LIST: PapaEliValidationItem[] = [
  { id: 1, title: 'Nom officiel du temple', section: 'Identité & Site public', detail: 'Dénomination exacte à afficher sur l’en-tête, les mentions légales et les reçus.', status: 'À valider' },
  { id: 2, title: 'Nom de la branche et de la lignée', section: 'Tradition', detail: 'Texte exact validé pour la page « Branche et lignée ».', status: 'En attente de texte' },
  { id: 3, title: 'Statut juridique', section: 'Mentions légales', detail: 'Association, fondation ou structure enregistrée au Gabon (nécessaire pour l’agrégateur de paiement et l’APDPVP).', status: 'À cadrer juridiquement' },
  { id: 4, title: 'Présentation officielle du responsable', section: 'Papa Eli & parcours', detail: 'Biographie autorisée et photographie validée de Papa Eli.', status: 'En attente de texte' },
  { id: 5, title: 'Contenus traditionnels publiables', section: 'Éthique & Enseignements', detail: 'Délimitation des enseignements publics et validation éventuelle des contenus sur les bains de chance.', status: 'À valider' },
  { id: 6, title: 'Services proposés', section: 'Consultations & Activités', detail: 'Liste exacte des consultations (présentiel Ntoum / distanciel) et cérémonies ouvertes.', status: 'À valider' },
  { id: 7, title: 'Tarifs', section: 'Paiements & Consultations', detail: 'Montants en FCFA (XAF), possibilité d’acompte ou paiement intégral par prestation.', status: 'À valider' },
  { id: 8, title: 'Moyens de paiement', section: 'Module de paiement', detail: 'Choix de l’agrégateur agréé au Gabon (Airtel Money, Moov Money, Carte bancaire) et règles pour les espèces.', status: 'À cadrer juridiquement' },
  { id: 9, title: 'Conditions de remboursement', section: 'Finances & CGV', detail: 'Délais d’annulation, report de rendez-vous et modalités de remboursement.', status: 'À valider' },
  { id: 10, title: 'Personnes habilitées aux dossiers', section: 'Confidentialité Patients', detail: 'Liste nominative des personnes autorisées avec Papa Eli à lire les dossiers patients.', status: 'À valider' },
  { id: 11, title: 'Personnes habilitées à administrer le site', section: 'Administration', detail: 'Désignation des administrateurs techniques et modérateurs de contenus.', status: 'À valider' },
  { id: 12, title: 'Autorisations réglementaires', section: 'APDPVP & Iboga', detail: 'Déclaration APDPVP (données personnelles/sensibles) et cadre réglementaire applicable au Gabon.', status: 'À cadrer juridiquement' },
  { id: 13, title: 'Budget', section: 'Infrastructure & Prestataires', detail: 'Validation des coûts d’hébergement (Netlify/Supabase Pro), visio (Daily/Jitsi) et frais agrégateur.', status: 'À valider' },
  { id: 14, title: 'Nom de domaine', section: 'Déploiement Netlify', detail: 'Choix et acquisition du domaine officiel (ex. .ga, .org ou .com) + configuration DNS HTTPS.', status: 'À valider' },
  { id: 15, title: 'Photos et vidéos officielles', section: 'Galerie & Site public', detail: 'Médias autorisés du temple à Ntoum (aucun symbole ou rituel non validé).', status: 'En attente de texte' },
  { id: 16, title: 'Coordonnées des relais à l’étranger', section: 'Venir au temple / Contact', detail: 'Contacts officiels éventuels pour les visiteurs et la diaspora.', status: 'En attente de texte' },
];
