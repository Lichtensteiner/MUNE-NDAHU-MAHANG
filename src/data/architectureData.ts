export interface DbTableSpec {
  name: string;
  domain: 'Comptes & permissions' | 'Consultations & patients' | 'Paiements' | 'Visioconférences' | 'Communication & événements';
  purpose: string;
  keyColumns: string[];
  rlsPolicy: string;
  sensitivity: 'Public validé' | 'Privé propriétaire' | 'Confidentiel strict' | 'Admin / Audit';
}

export interface EdgeFunctionSpec {
  name: string;
  trigger: string;
  responsibility: string;
  secretsUsed: string[];
}

export interface RlsRoleRule {
  resource: string;
  visiteur: string;
  client: string;
  patient: string;
  adminTech: string;
  papaEli: string;
}

export const DB_TABLES: DbTableSpec[] = [
  // 12.1 Comptes et permissions
  {
    name: 'profiles',
    domain: 'Comptes & permissions',
    purpose: 'Informations générales liées 1:1 à auth.users (nom complet, téléphone, pays, attestation majorité, consentement APDPVP).',
    keyColumns: ['id (PK, FK auth.users)', 'full_name', 'phone_e164', 'is_adult_attested', 'apdpvp_consent_at'],
    rlsPolicy: 'Lecture/édition par le propriétaire (auth.uid() = id) ou administrateur autorisé ; aucune suppression directe.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'user_roles',
    domain: 'Comptes & permissions',
    purpose: 'Attribution multi-rôles (client, patient, admin_tech, spiritual_lead, practitioner_authorized).',
    keyColumns: ['id (PK)', 'user_id (FK profiles)', 'role_code', 'granted_by', 'is_active'],
    rlsPolicy: 'Lecture par soi-même ou admin ; INSERT/UPDATE exclusivement via Edge Function avec service_role.',
    sensitivity: 'Admin / Audit',
  },
  {
    name: 'role_permissions',
    domain: 'Comptes & permissions',
    purpose: 'Matrice des permissions atomiques associées aux rôles (ex. read_patient_record, validate_traditional_content).',
    keyColumns: ['id (PK)', 'role_code', 'permission_key', 'description'],
    rlsPolicy: 'Lecture par utilisateurs authentifiés ; modification réservée aux migrations SQL.',
    sensitivity: 'Admin / Audit',
  },
  {
    name: 'access_audit_logs',
    domain: 'Comptes & permissions',
    purpose: 'Journal immuable (append-only) de chaque consultation de dossier patient, attribution de rôle ou opération financière.',
    keyColumns: ['id (PK)', 'actor_id', 'action_type', 'target_table', 'target_id', 'created_at'],
    rlsPolicy: 'Insertion via fonctions serveur uniquement ; lecture limitée au responsable spirituel et audit autorisé ; UPDATE/DELETE interdits.',
    sensitivity: 'Confidentiel strict',
  },

  // 12.2 Consultations et patients
  {
    name: 'appointments',
    domain: 'Consultations & patients',
    purpose: 'Demandes de consultation (présentiel à Ntoum ou distanciel), dates, statuts (pending, approved, confirmed, completed, cancelled).',
    keyColumns: ['id (PK)', 'patient_id (FK profiles)', 'mode (in_person|remote)', 'scheduled_at', 'status', 'payment_status'],
    rlsPolicy: 'Patient lit/crée ses propres demandes ; admin planifie la date sans lire le dossier médical ; responsable habilité valide.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'patient_records',
    domain: 'Consultations & patients',
    purpose: 'Dossiers confidentiels, questionnaires préalables et notes de suivi réservés.',
    keyColumns: ['id (PK)', 'patient_id (FK profiles)', 'intake_questionnaire (jsonb)', 'authorized_practitioner_ids', 'updated_at'],
    rlsPolicy: 'Accès STRICT : patient_id = auth.uid() OU rôle spiritual_lead / practitioner_authorized expressément habilité. Bloqué pour admin_tech.',
    sensitivity: 'Confidentiel strict',
  },
  {
    name: 'consultation_results',
    domain: 'Consultations & patients',
    purpose: 'Comptes rendus et orientations remis après une séance par Papa Eli ou personne habilitée.',
    keyColumns: ['id (PK)', 'appointment_id (FK)', 'patient_id (FK)', 'author_id (FK)', 'summary_encrypted'],
    rlsPolicy: 'Même barrière stricte que patient_records : uniquement patient concerné et responsables expressément habilités.',
    sensitivity: 'Confidentiel strict',
  },
  {
    name: 'patient_documents',
    domain: 'Consultations & patients',
    purpose: 'Métadonnées des fichiers stockés dans le bucket Storage privé patient-confidential.',
    keyColumns: ['id (PK)', 'patient_id (FK)', 'storage_object_path', 'document_type', 'uploaded_by'],
    rlsPolicy: 'Téléchargement uniquement via URL signée temporaire générée après contrôle RLS par Edge Function.',
    sensitivity: 'Confidentiel strict',
  },
  {
    name: 'private_messages',
    domain: 'Consultations & patients',
    purpose: 'Échanges privés entre le patient et les personnes expressément habilitées.',
    keyColumns: ['id (PK)', 'thread_patient_id (FK)', 'sender_id (FK)', 'body', 'read_at', 'created_at'],
    rlsPolicy: 'Lecture/écriture limitée au patient titulaire du fil et aux personnes habilitées ; invisible pour admin_tech.',
    sensitivity: 'Confidentiel strict',
  },

  // 12.3 Paiements
  {
    name: 'payments',
    domain: 'Paiements',
    purpose: 'Transactions (complet ou acompte) via Airtel Money, Moov Money, carte bancaire ou espèces enregistrées.',
    keyColumns: ['id (PK)', 'user_id (FK)', 'reference_code', 'provider', 'amount_xaf', 'payment_scope (full|deposit)', 'status'],
    rlsPolicy: 'Lecture par propriétaire et admin financier ; aucune validation ou passage à paid depuis le frontend.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'payment_events',
    domain: 'Paiements',
    purpose: 'Journal brut et clé d’idempotence des webhooks reçus des prestataires Mobile Money / CB.',
    keyColumns: ['id (PK)', 'payment_id (FK)', 'provider_event_id (UNIQUE)', 'signature_verified', 'payload (jsonb)'],
    rlsPolicy: 'Aucun accès frontend ; écriture/lecture exclusivement via Edge Functions (service_role).',
    sensitivity: 'Admin / Audit',
  },
  {
    name: 'receipts',
    domain: 'Paiements',
    purpose: 'Reçus officiels numérotés générés côté serveur après confirmation de paiement.',
    keyColumns: ['id (PK)', 'payment_id (FK)', 'user_id (FK)', 'receipt_number (UNIQUE)', 'pdf_storage_path', 'issued_at'],
    rlsPolicy: 'Lecture uniquement par le propriétaire (user_id = auth.uid()) et l’administration financière.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'refunds',
    domain: 'Paiements',
    purpose: 'Demandes et exécutions de remboursements tracés selon les conditions validées.',
    keyColumns: ['id (PK)', 'payment_id (FK)', 'amount_xaf', 'reason', 'processed_by', 'status'],
    rlsPolicy: 'Lecture propriétaire/admin ; création uniquement via Edge Function sécurisée.',
    sensitivity: 'Admin / Audit',
  },

  // 12.4 Visioconférences
  {
    name: 'video_sessions',
    domain: 'Visioconférences',
    purpose: 'Salles privées Daily/Jitsi créées après confirmation serveur et paiement du rendez-vous.',
    keyColumns: ['id (PK)', 'appointment_id (FK)', 'provider_room_name', 'starts_at', 'ends_at', 'status (scheduled|live|closed)'],
    rlsPolicy: 'Lecture des métadonnées non secrètes par participants inscrits ; aucun jeton ou secret stocké en table.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'video_participants',
    domain: 'Visioconférences',
    purpose: 'Liste blanche des utilisateurs autorisés à demander un jeton temporaire pour une salle.',
    keyColumns: ['id (PK)', 'session_id (FK)', 'user_id (FK)', 'participant_role (host|guest)', 'joined_at'],
    rlsPolicy: 'Un utilisateur ne voit que sa propre autorisation ; le responsable voit les participants de sa séance.',
    sensitivity: 'Privé propriétaire',
  },

  // 12.5 Communication et événements
  {
    name: 'events',
    domain: 'Communication & événements',
    purpose: 'Activités, rencontres et cérémonies publiques validées par Papa Eli avec gestion de capacité.',
    keyColumns: ['id (PK)', 'title', 'event_date', 'location', 'capacity', 'price_xaf', 'validation_status'],
    rlsPolicy: 'Lecture publique si validation_status = published ; gestion complète par admin.',
    sensitivity: 'Public validé',
  },
  {
    name: 'event_registrations',
    domain: 'Communication & événements',
    purpose: 'Inscriptions des clients aux événements et lien avec le paiement.',
    keyColumns: ['id (PK)', 'event_id (FK)', 'user_id (FK)', 'payment_id (FK)', 'status'],
    rlsPolicy: 'Client gère ses inscriptions ; admin consulte la liste pour l’accueil.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'posts',
    domain: 'Communication & événements',
    purpose: 'Actualités, annonces et textes d’enseignements publics soumis à validation.',
    keyColumns: ['id (PK)', 'slug (UNIQUE)', 'title', 'category', 'validation_status', 'validated_by', 'published_at'],
    rlsPolicy: 'Public uniquement si validation_status = published et published_at <= now().',
    sensitivity: 'Public validé',
  },
  {
    name: 'gallery_media',
    domain: 'Communication & événements',
    purpose: 'Photographies et vidéos officielles autorisées du temple.',
    keyColumns: ['id (PK)', 'media_type (photo|video)', 'storage_path', 'caption', 'authorized_by_spiritual_lead'],
    rlsPolicy: 'Public uniquement si authorized_by_spiritual_lead = true.',
    sensitivity: 'Public validé',
  },
  {
    name: 'notifications',
    domain: 'Communication & événements',
    purpose: 'Notifications internes et rappels (rendez-vous, paiements, visioconférence, événements).',
    keyColumns: ['id (PK)', 'user_id (FK)', 'channel (in_app|email)', 'title', 'is_read', 'created_at'],
    rlsPolicy: 'Chaque utilisateur ne lit et ne marque comme lu que ses propres notifications.',
    sensitivity: 'Privé propriétaire',
  },
  {
    name: 'contact_requests',
    domain: 'Communication & événements',
    purpose: 'Messages envoyés depuis le formulaire public de contact.',
    keyColumns: ['id (PK)', 'sender_name', 'sender_email', 'subject', 'message', 'handled_status'],
    rlsPolicy: 'Insertion contrôlée (anti-spam/rate limit) ; lecture réservée à l’administration.',
    sensitivity: 'Admin / Audit',
  },
  {
    name: 'settings',
    domain: 'Communication & événements',
    purpose: 'Paramètres généraux du site (horaires d’accueil, relais, statuts de validation).',
    keyColumns: ['key (PK)', 'value (jsonb)', 'is_public', 'updated_by'],
    rlsPolicy: 'Lecture publique si is_public = true ; modification admin uniquement.',
    sensitivity: 'Public validé',
  },
];

export const EDGE_FUNCTIONS: EdgeFunctionSpec[] = [
  {
    name: 'create-payment-intent',
    trigger: 'Appel client authentifié (Client / Patient)',
    responsibility: 'Calcule le montant côté serveur à partir des tarifs validés (complet ou acompte), crée la ligne payments en attente et initialise la session auprès de l’agrégateur Mobile Money / CB.',
    secretsUsed: ['PAYMENT_AGGREGATOR_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
  },
  {
    name: 'payment-webhook',
    trigger: 'Webhook HTTPS du prestataire de paiement',
    responsibility: 'Vérifie la signature cryptographique du prestataire, garantit l’idempotence via payment_events, met à jour payments, confirme le rendez-vous/inscription et déclenche le reçu.',
    secretsUsed: ['PAYMENT_WEBHOOK_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  },
  {
    name: 'record-cash-payment',
    trigger: 'Appel Administrateur habilité',
    responsibility: 'Enregistre un règlement en espèces perçu sur place à Ntoum, génère un numéro de reçu officiel et inscrit une trace obligatoire dans access_audit_logs.',
    secretsUsed: ['SUPABASE_SERVICE_ROLE_KEY'],
  },
  {
    name: 'issue-video-token',
    trigger: 'Clic « Rejoindre » à l’heure prévue',
    responsibility: 'Vérifie l’inscription dans video_participants, la confirmation serveur du rendez-vous et la fenêtre horaire, puis émet un jeton Daily/Jitsi à durée limitée (sans enregistrement automatique).',
    secretsUsed: ['VIDEO_PROVIDER_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
  },
  {
    name: 'sign-patient-document',
    trigger: 'Patient ou Responsable habilité',
    responsibility: 'Contrôle l’habilitation sur patient_documents, journalise l’accès dans access_audit_logs et retourne une URL signée Supabase Storage valable 120 secondes.',
    secretsUsed: ['SUPABASE_SERVICE_ROLE_KEY'],
  },
  {
    name: 'assign-sensitive-role',
    trigger: 'Administration autorisée',
    responsibility: 'Attribue ou révoque un rôle dans user_roles côté serveur (jamais modifiable par l’utilisateur) et journalise l’opération.',
    secretsUsed: ['SUPABASE_SERVICE_ROLE_KEY'],
  },
];

export const RLS_MATRIX: RlsRoleRule[] = [
  {
    resource: 'Pages publiques, actualités, galerie & événements validés',
    visiteur: 'Lecture seule (publiés)',
    client: 'Lecture seule (publiés)',
    patient: 'Lecture seule (publiés)',
    adminTech: 'Lecture + brouillons',
    papaEli: 'Validation & publication',
  },
  {
    resource: 'Profil personnel & inscriptions événements',
    visiteur: 'Aucun accès',
    client: 'Ses données uniquement',
    patient: 'Ses données uniquement',
    adminTech: 'Gestion comptes / accueil',
    papaEli: 'Consultation autorisée',
  },
  {
    resource: 'Paiements, transactions & reçus',
    visiteur: 'Aucun accès',
    client: 'Ses paiements & reçus',
    patient: 'Ses paiements & reçus',
    adminTech: 'Suivi financier / espèces',
    papaEli: 'Supervision financière',
  },
  {
    resource: 'Rendez-vous (statut, date, salle vidéo)',
    visiteur: 'Aucun accès',
    client: 'Aucun accès (sauf cumul patient)',
    patient: 'Ses rendez-vous uniquement',
    adminTech: 'Planification & report',
    papaEli: 'Validation & clôture',
  },
  {
    resource: 'Dossiers patients, résultats, documents & messagerie privée',
    visiteur: 'INTERDIT',
    client: 'INTERDIT',
    patient: 'Son propre dossier uniquement',
    adminTech: 'INTERDIT (RLS bloquant)',
    papaEli: 'Accès complet habilité + audit',
  },
  {
    resource: 'Rôles, permissions & journaux d’audit',
    visiteur: 'INTERDIT',
    client: 'Lecture de ses rôles',
    patient: 'Lecture de ses rôles',
    adminTech: 'Attribution rôles non sensibles',
    papaEli: 'Habilitations patients & audit',
  },
];
