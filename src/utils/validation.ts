import { z } from 'zod';

const BLOCKED_URL_SCHEMES = ['javascript:', 'data:', 'vbscript:', 'file:'];

export const safeUuidSchema = z.string().uuid('Identifiant UUID invalide.');

export const safeEmailSchema = z
  .string()
  .trim()
  .min(5, 'Adresse e-mail trop courte.')
  .max(180, 'Adresse e-mail trop longue.')
  .email('Format d’adresse e-mail invalide.')
  .transform((v) => v.toLowerCase());

export const safePhoneSchema = z
  .string()
  .trim()
  .max(30, 'Numéro de téléphone trop long.')
  .regex(/^[+0-9()\-\s.]*$/, 'Format de numéro de téléphone invalide.')
  .optional()
  .nullable();

export const MIN_PASSWORD_LENGTH = 12;

const COMMON_WEAK_FRAGMENTS = [
  'password',
  'motdepasse',
  'azerty',
  'qwerty',
  '123456',
  '654321',
  '000000',
  'admin123',
  'citrag',
  'ndahumahang',
  'munendahu',
  'welcome',
  'bonjour',
  'letmein',
  'iloveyou',
];

export function isWeakPassword(password: string): boolean {
  const normalized = password.toLowerCase().replace(/[\s._\-!@#$%^&*]/g, '');
  if (COMMON_WEAK_FRAGMENTS.some((frag) => normalized.includes(frag))) {
    return true;
  }
  if (/(.)\1{3,}/.test(password)) {
    return true;
  }
  return false;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Très faible' | 'Faible' | 'Moyen' | 'Robuste' | 'Très robuste';
  isWeak: boolean;
  isStrongEnough: boolean;
  rules: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasDigit: boolean;
    hasSpecial: boolean;
    notWeak: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const rules = {
    minLength: password.length >= MIN_PASSWORD_LENGTH,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasDigit: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
    notWeak: password.length > 0 && !isWeakPassword(password),
  };

  if (!password) {
    return { score: 0, label: 'Très faible', isWeak: true, isStrongEnough: false, rules };
  }

  const weak = !rules.notWeak;
  const passed =
    (rules.minLength ? 1 : 0) +
    (rules.hasUpper ? 1 : 0) +
    (rules.hasLower ? 1 : 0) +
    (rules.hasDigit ? 1 : 0) +
    (rules.hasSpecial ? 1 : 0);

  let score: 0 | 1 | 2 | 3 | 4;
  if (weak || password.length < 8) {
    score = 1;
  } else if (passed <= 2) {
    score = 1;
  } else if (passed <= 3) {
    score = 2;
  } else if (passed === 4 || password.length < 16) {
    score = passed === 5 ? 3 : 2;
  } else {
    score = 4;
  }

  const isStrongEnough =
    rules.minLength &&
    rules.hasUpper &&
    rules.hasLower &&
    rules.hasDigit &&
    rules.hasSpecial &&
    rules.notWeak;

  if (!isStrongEnough && score >= 3) {
    score = 2;
  }

  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    0: 'Très faible',
    1: 'Faible',
    2: 'Moyen',
    3: 'Robuste',
    4: 'Très robuste',
  };

  return { score, label: labels[score], isWeak: weak, isStrongEnough, rules };
}

export const strongPasswordSchema = z
  .string()
  .min(
    MIN_PASSWORD_LENGTH,
    `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`
  )
  .max(128, 'Le mot de passe est trop long (128 caractères maximum).')
  .regex(/[A-Z]/, 'Incluez au moins une lettre majuscule.')
  .regex(/[a-z]/, 'Incluez au moins une lettre minuscule.')
  .regex(/[0-9]/, 'Incluez au moins un chiffre.')
  .regex(/[^A-Za-z0-9]/, 'Incluez au moins un caractère spécial.')
  .refine(
    (val) => !isWeakPassword(val),
    'Ce mot de passe est trop prévisible ou contient une suite répétitive. Choisissez une combinaison plus unique.'
  );

export const safeHttpsUrlSchema = z
  .string()
  .trim()
  .max(1000, 'URL trop longue.')
  .refine((val) => {
    const lower = val.toLowerCase();
    if (BLOCKED_URL_SCHEMES.some((s) => lower.startsWith(s))) return false;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Seules les URLs https:// valides sont autorisées.');

export const safeMediaOrLocalUrlSchema = z
  .string()
  .trim()
  .max(1000, 'URL média trop longue.')
  .refine((val) => {
    const lower = val.toLowerCase();
    if (BLOCKED_URL_SCHEMES.some((s) => lower.startsWith(s))) return false;
    if (val.startsWith('/assets/') || val.startsWith('/src/assets/')) {
      return !val.includes('..');
    }
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL média invalide : utilisez https:// ou un chemin /assets/ sécurisé.');

export function sanitizeExternalHttpsUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const parsed = safeHttpsUrlSchema.safeParse(rawUrl);
  return parsed.success ? parsed.data : null;
}

export const loginFormSchema = z.object({
  email: safeEmailSchema,
  password: z.string().min(1, 'Veuillez saisir votre mot de passe.').max(128),
});

export const registerFormSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Le nom complet doit contenir au moins 2 caractères.')
    .max(120, 'Le nom complet est trop long.'),
  email: safeEmailSchema,
  password: strongPasswordSchema,
  isAdultAttested: z.boolean(),
  apdpvpAccepted: z.literal(true, {
    message: 'Vous devez accepter la politique de confidentialité APDPVP (Loi n°025/2023).',
  }),
});

export const supportRequestSchema = z.object({
  senderName: z
    .string()
    .trim()
    .min(2, 'Veuillez indiquer votre nom complet.')
    .max(120, 'Le nom est trop long.'),
  senderEmail: safeEmailSchema,
  subject: z
    .string()
    .trim()
    .min(3, 'Veuillez indiquer un objet.')
    .max(180, 'L’objet est trop long.'),
  message: z
    .string()
    .trim()
    .min(10, 'Votre message doit contenir au moins 10 caractères.')
    .max(3000, 'Votre message dépasse 3000 caractères.'),
  category: z.enum(['contact', 'assistance', 'patient_access']),
});

export const profileUpdateSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'Le nom complet doit contenir au moins 2 caractères.')
    .max(120, 'Le nom complet est trop long.'),
  phone: safePhoneSchema,
  country: z.string().trim().max(80).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
});

export const contentInputSchema = z.object({
  category: z.enum(['news', 'announcement', 'publication', 'service', 'faq', 'page_section']),
  title: z.string().trim().min(3, 'Titre trop court.').max(180, 'Titre trop long.'),
  subtitle: z.string().trim().max(300).optional().nullable(),
  body: z.string().trim().min(10, 'Contenu trop court.').max(8000, 'Contenu trop long.'),
  image_url: z.union([z.literal(''), safeMediaOrLocalUrlSchema]).optional().nullable(),
  image_storage_path: z
    .string()
    .trim()
    .max(500, 'Chemin de stockage trop long.')
    .refine(
      (val) => !val || (!val.includes('..') && !val.startsWith('/') && !val.startsWith('\\')),
      'Chemin de stockage invalide.'
    )
    .optional()
    .nullable(),
  show_on_home: z.boolean().optional(),
  status: z.enum(['draft', 'pending_validation', 'validated', 'scheduled', 'published']),
  display_order: z.number().int().min(-1000).max(10000).optional(),
});

export const eventInputSchema = z.object({
  title: z.string().trim().min(3, 'Titre trop court.').max(180, 'Titre trop long.'),
  description: z.string().trim().min(10, 'Description trop courte.').max(4000, 'Description trop longue.'),
  event_date: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Date d’événement invalide.'),
  location: z.string().trim().min(3, 'Lieu obligatoire.').max(200, 'Lieu trop long.'),
  capacity: z.number().int().positive().max(10000).optional().nullable(),
  registration_open: z.boolean(),
  status: z.enum(['draft', 'pending_validation', 'published', 'cancelled']),
});

export const mediaInputSchema = z.object({
  title: z.string().trim().min(2, 'Titre obligatoire.').max(160, 'Titre trop long.'),
  subtitle: z.string().trim().max(280).optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
  category: z
    .enum([
      'vie_temple',
      'ceremonies_evenements',
      'activites_communautaires',
      'culture_traditions',
      'actualites',
      'galerie_photo',
      'archives',
    ])
    .optional(),
  media_type: z.enum(['photo', 'video', 'document']),
  media_url: safeMediaOrLocalUrlSchema,
  thumbnail_url: z.union([z.literal(''), safeMediaOrLocalUrlSchema]).optional().nullable(),
  alt_text: z.string().trim().max(400).optional().nullable(),
  status: z.enum(['draft', 'pending_validation', 'validated', 'scheduled', 'published']),
  display_order: z.number().int().min(-1000).max(10000).optional(),
});

export const patientRecordSchema = z.object({
  patientId: safeUuidSchema,
  isAdultAttested: z.boolean(),
  intakeNotes: z.string().trim().max(3000, 'Texte trop long (3000 caractères max).'),
});

export const appointmentRequestSchema = z.object({
  patientId: safeUuidSchema,
  mode: z.enum(['video', 'audio', 'whatsapp', 'in_person', 'remote']),
  preferredDate: z
    .string()
    .optional()
    .refine((v) => !v || !Number.isNaN(new Date(v).getTime()), 'Date souhaitée invalide.'),
  motifSummary: z
    .string()
    .trim()
    .min(10, 'Veuillez détailler votre demande (10 caractères min.).')
    .max(1500, 'Texte trop long (1500 caractères max).'),
});

export const confidentialMessageSchema = z.object({
  patientId: safeUuidSchema,
  senderId: safeUuidSchema,
  senderRole: z.enum(['patient', 'spiritual_responsible']),
  body: z.string().trim().min(1, 'Le message ne peut pas être vide.').max(3000, 'Message trop long.'),
});

export const patientAccompanimentRequestSchema = z
  .object({
    contactFullName: z
      .string()
      .trim()
      .min(2, 'Veuillez indiquer votre nom et prénom (2 caractères min.).')
      .max(140, 'Nom complet trop long.'),
    contactPhone: safePhoneSchema,
    contactEmail: z.union([z.literal(''), safeEmailSchema]).optional().nullable(),
    contactCity: z.string().trim().max(100, 'Ville trop longue.').optional().nullable(),
    contactCountry: z.string().trim().max(100, 'Pays trop long.').optional().nullable(),
    preferredMode: z.enum(['video', 'audio', 'whatsapp', 'in_person', 'remote', 'undecided']),
    categoryId: z.string().trim().optional().nullable(),
    generalSubject: z
      .string()
      .trim()
      .min(5, 'Veuillez décrire brièvement l’objet de votre demande (5 caractères min.).')
      .max(1000, 'Texte trop long (1000 caractères max).'),
    requestDescription: z.string().trim().max(3000, 'Description trop longue (3000 caractères max).').optional().nullable(),
    isBwitiInitiated: z.boolean().nullable().optional(),
    knowsTraditionalBranch: z.enum(['yes', 'no', 'unknown']).optional(),
    traditionalBranch: z.string().trim().max(160, 'Nom de branche trop long.').optional().nullable(),
    consultedNimaBefore: z.boolean().nullable().optional(),
    privacyConsent: z.boolean().optional(),
  })
  .refine(
    (data) => data.knowsTraditionalBranch !== 'yes' || (data.traditionalBranch ?? '').trim().length >= 2,
    {
      message: 'Veuillez préciser votre branche traditionnelle ou sélectionner « Je ne sais pas ».',
      path: ['traditionalBranch'],
    }
  );

export const consultationPrivateNoteSchema = z.object({
  requestId: safeUuidSchema,
  body: z
    .string()
    .trim()
    .min(2, 'Votre observation privée doit contenir au moins 2 caractères.')
    .max(3000, 'Observation trop longue (3000 caractères max).'),
});

export const nimaAvailabilitySettingsSchema = z
  .object({
    workingDays: z.array(z.number().int().min(1).max(7)).min(1, 'Sélectionnez au moins un jour de consultation.'),
    dayStartTime: z.string().regex(/^\d{2}:\d{2}$/, 'Heure de début invalide (HH:MM).'),
    dayEndTime: z.string().regex(/^\d{2}:\d{2}$/, 'Heure de fin invalide (HH:MM).'),
    defaultDurationMinutes: z.number().int().min(15).max(180),
    bufferMinutes: z.number().int().min(0).max(120),
    maxConsultationsPerDay: z.number().int().min(1).max(24),
  })
  .refine(
    (d) => d.dayEndTime > d.dayStartTime,
    'L’heure de fin doit être postérieure à l’heure de début.'
  );

export const patientReplySchema = z.object({
  requestId: safeUuidSchema,
  replyMessage: z
    .string()
    .trim()
    .min(2, 'Votre réponse doit contenir au moins 2 caractères.')
    .max(2000, 'Votre réponse dépasse 2000 caractères.'),
});

export const availabilitySlotSchema = z
  .object({
    startAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Date de début invalide.'),
    endAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Date de fin invalide.'),
    mode: z.enum(['in_person', 'remote', 'both']),
  })
  .refine(
    (data) => new Date(data.endAt).getTime() > new Date(data.startAt).getTime(),
    'L’heure de fin doit être postérieure à l’heure de début.'
  );

export const roleSchema = z.enum(['member', 'patient', 'spiritual_responsible', 'editor', 'administrator']);

export function getFirstZodErrorMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Données saisies invalides.';
}
