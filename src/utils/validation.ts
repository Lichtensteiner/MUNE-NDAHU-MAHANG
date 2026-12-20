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

export const strongPasswordSchema = z
  .string()
  .min(10, 'Le mot de passe doit contenir au moins 10 caractères.')
  .max(128, 'Le mot de passe est trop long.')
  .regex(/[A-Z]/, 'Incluez au moins une lettre majuscule.')
  .regex(/[a-z]/, 'Incluez au moins une lettre minuscule.')
  .regex(/[0-9]/, 'Incluez au moins un chiffre.')
  .regex(/[^A-Za-z0-9]/, 'Incluez au moins un caractère spécial.');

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
  mode: z.enum(['in_person', 'remote']),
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
  senderRole: z.enum(['patient', 'responsible']),
  body: z.string().trim().min(1, 'Le message ne peut pas être vide.').max(3000, 'Message trop long.'),
});

export const roleSchema = z.enum(['member', 'patient', 'responsible', 'editor', 'administrator']);

export function getFirstZodErrorMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Données saisies invalides.';
}
