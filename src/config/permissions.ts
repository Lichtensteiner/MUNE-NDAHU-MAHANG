import type { AppRole, OfficialRole } from '../types/domain';

export type SpaceId =
  | 'member'
  | 'patient'
  | 'editor'
  | 'spiritual_responsible'
  | 'administrator';

export type PermissionKey =
  | 'space:member'
  | 'space:patient'
  | 'space:editor'
  | 'space:spiritual_responsible'
  | 'space:administrator'
  | 'member:profile'
  | 'member:events'
  | 'member:messaging'
  | 'patient:own_records'
  | 'patient:own_documents'
  | 'patient:own_appointments'
  | 'patient:own_messages'
  | 'patient:manage_consent'
  | 'editorial:draft_content'
  | 'editorial:manage_events'
  | 'editorial:manage_media'
  | 'editorial:manage_translations'
  | 'editorial:publish'
  | 'direction:manage_users'
  | 'direction:manage_roles'
  | 'direction:manage_settings'
  | 'direction:manage_features'
  | 'direction:manage_permissions'
  | 'direction:view_statistics'
  | 'direction:view_audit_logs'
  | 'direction:supervise_activities'
  | 'direction:supervise_messaging'
  | 'direction:moderate_community'
  | 'direction:manage_ai'
  | 'direction:manage_notifications'
  | 'direction:request_exceptional_access'
  | 'direction:request_direction_change';

export const OFFICIAL_ROLES: readonly OfficialRole[] = [
  'member',
  'patient',
  'editor',
  'spiritual_responsible',
  'administrator',
] as const;

export const DIRECTION_ROLES: readonly OfficialRole[] = [
  'spiritual_responsible',
  'administrator',
] as const;

export const DIRECTION_PERMISSIONS: readonly PermissionKey[] = [
  'editorial:draft_content',
  'editorial:manage_events',
  'editorial:manage_media',
  'editorial:manage_translations',
  'editorial:publish',
  'direction:manage_users',
  'direction:manage_roles',
  'direction:manage_settings',
  'direction:manage_features',
  'direction:manage_permissions',
  'direction:view_statistics',
  'direction:view_audit_logs',
  'direction:supervise_activities',
  'direction:supervise_messaging',
  'direction:moderate_community',
  'direction:manage_ai',
  'direction:manage_notifications',
  'direction:request_exceptional_access',
  'direction:request_direction_change',
] as const;

/**
 * Matrice centralisée des permissions pour les 5 rôles officiels.
 * RÈGLES STRICTES :
 *  - spiritual_responsible et administrator disposent exactement du même niveau d'autorité administrative.
 *  - Aucun des deux rôles de direction ne reçoit d'accès automatique aux dossiers patients ni aux messages privés.
 *  - L'éditeur ne peut pas gérer les rôles ni les paramètres de sécurité.
 *  - Le membre n'accède pas à l'administration.
 *  - Le patient ne consulte que ses propres données.
 */
export const ROLE_PERMISSIONS_MATRIX: Record<OfficialRole, readonly PermissionKey[]> = {
  member: ['space:member', 'member:profile', 'member:events', 'member:messaging'],
  patient: [
    'space:patient',
    'patient:own_records',
    'patient:own_documents',
    'patient:own_appointments',
    'patient:own_messages',
    'patient:manage_consent',
    'member:messaging',
  ],
  editor: [
    'space:editor',
    'editorial:draft_content',
    'editorial:manage_events',
    'editorial:manage_media',
    'editorial:manage_translations',
    'member:messaging',
  ],
  spiritual_responsible: [
    'space:spiritual_responsible',
    'space:administrator',
    'member:messaging',
    ...DIRECTION_PERMISSIONS,
  ],
  administrator: [
    'space:administrator',
    'space:spiritual_responsible',
    'member:messaging',
    ...DIRECTION_PERMISSIONS,
  ],
};

export interface RoleMetadata {
  role: OfficialRole;
  label: string;
  shortLabel: string;
  description: string;
  route: string;
  legacyRoutes?: string[];
  accentBadgeClass: string;
}

export const ROLE_METADATA: Record<OfficialRole, RoleMetadata> = {
  member: {
    role: 'member',
    label: 'Membre',
    shortLabel: 'Membre',
    description: 'Profil personnel, événements, communauté et messagerie instantanée.',
    route: '/espace-membre',
    legacyRoutes: ['/espace-client'],
    accentBadgeClass: 'bg-[#1B4332]/12 text-[#1B4332] dark:bg-[#1B4332]/30 dark:text-[#C9E4D3]',
  },
  patient: {
    role: 'patient',
    label: 'Patient',
    shortLabel: 'Patient',
    description: 'Dossier personnel isolé, rendez-vous, documents et échanges confidentiels.',
    route: '/espace-patient',
    accentBadgeClass: 'bg-[#A68438]/15 text-[#7A5E1D] dark:bg-[#A68438]/25 dark:text-[#E7CA7C]',
  },
  editor: {
    role: 'editor',
    label: 'Éditeur',
    shortLabel: 'Éditeur',
    description: 'Rédaction des contenus, événements, médiathèque et traductions (sans accès sécurité/rôles).',
    route: '/espace-editeur',
    accentBadgeClass: 'bg-[#5C4033]/12 text-[#5C4033] dark:bg-[#5C4033]/30 dark:text-[#E2C8B8]',
  },
  spiritual_responsible: {
    role: 'spiritual_responsible',
    label: 'Responsable spirituel',
    shortLabel: 'Dir. spirituelle',
    description: 'Direction spirituelle & autorité administrative complète (égalité avec l’Administrateur).',
    route: '/espace-direction-spirituelle',
    legacyRoutes: ['/espace-responsable'],
    accentBadgeClass: 'bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/60',
  },
  administrator: {
    role: 'administrator',
    label: 'Administrateur',
    shortLabel: 'Administrateur',
    description: 'Gouvernance complète de la plateforme, comptes, rôles, paramètres et audit.',
    route: '/administration',
    accentBadgeClass: 'bg-[#111411] text-[#E7CA7C] border border-[#A68438]/60',
  },
};

export interface SpaceDescriptor {
  id: SpaceId;
  role: OfficialRole;
  title: string;
  subtitle: string;
  route: string;
  badge: string;
}

export const SPACE_DESCRIPTORS: readonly SpaceDescriptor[] = [
  {
    id: 'member',
    role: 'member',
    title: 'Espace Membre',
    subtitle: 'Profil, événements, communauté, notifications et messagerie',
    route: '/espace-membre',
    badge: 'Membre',
  },
  {
    id: 'patient',
    role: 'patient',
    title: 'Espace Patient',
    subtitle: 'Suivi personnel isolé, documents, rendez-vous et autorisations',
    route: '/espace-patient',
    badge: 'Confidentiel',
  },
  {
    id: 'editor',
    role: 'editor',
    title: 'Espace Éditeur',
    subtitle: 'Contenus, publications, événements, médiathèque et traductions',
    route: '/espace-editeur',
    badge: 'Éditorial',
  },
  {
    id: 'spiritual_responsible',
    role: 'spiritual_responsible',
    title: 'Direction Spirituelle',
    subtitle: 'Autorité spirituelle et administration générale à égalité',
    route: '/espace-direction-spirituelle',
    badge: 'Direction',
  },
  {
    id: 'administrator',
    role: 'administrator',
    title: 'Administration Générale',
    subtitle: 'Gouvernance, comptes & rôles, paramètres, audit et supervision',
    route: '/administration',
    badge: 'Direction',
  },
] as const;

/**
 * Normalise un rôle venant de Supabase en assurant la rétrocompatibilité
 * tant que la migration SQL 'responsible' -> 'spiritual_responsible' n'est pas appliquée.
 */
export function normalizeAppRole(rawRole: unknown): OfficialRole | null {
  if (typeof rawRole !== 'string') return null;
  const cleaned = rawRole.trim().toLowerCase();
  if (cleaned === 'responsible' || cleaned === 'spiritual_responsible') {
    return 'spiritual_responsible';
  }
  if (
    cleaned === 'member' ||
    cleaned === 'patient' ||
    cleaned === 'editor' ||
    cleaned === 'administrator'
  ) {
    return cleaned;
  }
  return null;
}

export function normalizeRoleList(rawRoles: readonly unknown[]): OfficialRole[] {
  const out = new Set<OfficialRole>();
  for (const raw of rawRoles) {
    const normalized = normalizeAppRole(raw);
    if (normalized) out.add(normalized);
  }
  return OFFICIAL_ROLES.filter((role) => out.has(role));
}

export function isOfficialRole(role: AppRole | string): role is OfficialRole {
  return (OFFICIAL_ROLES as readonly string[]).includes(role);
}

export function isDirectionRole(roles: readonly AppRole[]): boolean {
  const normalized = normalizeRoleList(roles);
  return normalized.includes('administrator') || normalized.includes('spiritual_responsible');
}

export function isProtectedDirectionRole(role: OfficialRole | string): boolean {
  const normalized = normalizeAppRole(role);
  return normalized === 'administrator' || normalized === 'spiritual_responsible';
}

export function getEffectivePermissions(roles: readonly AppRole[]): Set<PermissionKey> {
  const perms = new Set<PermissionKey>();
  for (const role of normalizeRoleList(roles)) {
    for (const key of ROLE_PERMISSIONS_MATRIX[role]) {
      perms.add(key);
    }
  }
  return perms;
}

export function hasPermission(roles: readonly AppRole[], permission: PermissionKey): boolean {
  return getEffectivePermissions(roles).has(permission);
}

export function hasAnyRole(roles: readonly AppRole[], requiredRoles: readonly AppRole[]): boolean {
  if (!requiredRoles.length) return true;
  const normalizedUser = new Set(normalizeRoleList(roles));
  return requiredRoles.some((req) => {
    const normReq = normalizeAppRole(req);
    return normReq ? normalizedUser.has(normReq) : false;
  });
}

/**
 * Retourne les espaces autorisés pour un compte multi-rôles.
 * Les rôles spiritual_responsible et administrator ouvrent tous deux les deux
 * vues de direction (égalité administrative), tout en préservant les autres rôles cumulés.
 */
export function getAccessibleSpaces(roles: readonly AppRole[]): SpaceDescriptor[] {
  const perms = getEffectivePermissions(roles);
  return SPACE_DESCRIPTORS.filter((space) => {
    const requiredPerm = `space:${space.id}` as PermissionKey;
    return perms.has(requiredPerm);
  });
}

/**
 * Détermine la route de destination après authentification :
 *  - 0 ou 1 espace autorisé -> redirection directe vers cet espace (fallback /espace-membre).
 *  - Plusieurs espaces autorisés -> redirection vers /choisir-espace.
 */
export function resolvePostLoginDestination(
  roles: readonly AppRole[],
  requestedFrom?: string | null
): string {
  const spaces = getAccessibleSpaces(roles);

  if (requestedFrom && requestedFrom.startsWith('/') && !requestedFrom.startsWith('//')) {
    const cleanPath = requestedFrom.split(/[?#]/, 1)[0];
    const authPages = ['/connexion', '/inscription', '/reinitialiser-mot-de-passe', '/choisir-espace'];
    if (!authPages.includes(cleanPath)) {
      // Vérifier si l'utilisateur a bien accès à l'espace demandé
      const matchingSpace = SPACE_DESCRIPTORS.find(
        (s) => cleanPath === s.route || ROLE_METADATA[s.role].legacyRoutes?.includes(cleanPath)
      );
      if (!matchingSpace) {
        return requestedFrom;
      }
      if (spaces.some((s) => s.id === matchingSpace.id)) {
        return requestedFrom;
      }
    }
  }

  if (spaces.length === 1) {
    return spaces[0].route;
  }
  if (spaces.length > 1) {
    return '/choisir-espace';
  }
  return '/espace-membre';
}

export function inferActiveRoleFromPath(
  pathname: string,
  userRoles: readonly AppRole[]
): OfficialRole {
  const normalized = normalizeRoleList(userRoles);
  if (pathname.startsWith('/administration') && isDirectionRole(normalized)) {
    return normalized.includes('administrator') ? 'administrator' : 'spiritual_responsible';
  }
  if (
    (pathname.startsWith('/espace-direction-spirituelle') ||
      pathname.startsWith('/espace-responsable')) &&
    isDirectionRole(normalized)
  ) {
    return normalized.includes('spiritual_responsible') ? 'spiritual_responsible' : 'administrator';
  }
  if (pathname.startsWith('/espace-editeur') && normalized.includes('editor')) {
    return 'editor';
  }
  if (pathname.startsWith('/espace-patient') && normalized.includes('patient')) {
    return 'patient';
  }
  if (normalized.includes('member')) return 'member';
  return normalized[0] ?? 'member';
}

export function getRoleLabel(role: AppRole | string): string {
  const normalized = normalizeAppRole(role);
  if (!normalized) return 'Visiteur';
  return ROLE_METADATA[normalized].label;
}

export function getRoleShortLabel(role: AppRole | string): string {
  const normalized = normalizeAppRole(role);
  if (!normalized) return 'Visiteur';
  return ROLE_METADATA[normalized].shortLabel;
}
