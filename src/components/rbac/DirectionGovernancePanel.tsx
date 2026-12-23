import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserX,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  getRoleLabel,
  isProtectedDirectionRole,
  normalizeRoleList,
  OFFICIAL_ROLES,
  ROLE_METADATA,
} from '../../config/permissions';
import {
  fetchAuditLogs,
  fetchDirectionChangeRequests,
  fetchPatientCareAssignments,
  manageUserRoleWithAudit,
  requestExceptionalDirectionChange,
  requestExceptionalPatientAccess,
  reviewExceptionalDirectionChange,
  reviewExceptionalPatientAccess,
  revokePatientCareAssignment,
  updateAccountStatusWithAudit,
} from '../../services/rbacService';
import type {
  AccountStatus,
  AdminMemberSummary,
  AuditLogEntry,
  DirectionChangeActionType,
  DirectionChangeRequest,
  OfficialRole,
  PatientAccessRequest,
  PatientAccessScope,
  PatientCareAssignment,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface DirectionGovernancePanelProps {
  members: AdminMemberSummary[];
  onRefreshMembers: () => Promise<void>;
  initialSubTab?: 'accounts' | 'direction_requests' | 'patient_access' | 'audit';
}

const SCOPE_LABELS: Record<PatientAccessScope, string> = {
  appointments: 'Rendez-vous',
  records: 'Dossier personnel',
  documents: 'Documents',
  messages: 'Messages privés',
  location: 'Position partagée',
};

export const DirectionGovernancePanel: React.FC<DirectionGovernancePanelProps> = ({
  members,
  onRefreshMembers,
  initialSubTab,
}) => {
  const { user, activeRole } = useAuth();
  const [subTab, setSubTab] = useState<'accounts' | 'direction_requests' | 'patient_access' | 'audit'>(
    initialSubTab ?? 'accounts'
  );

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [directionRequests, setDirectionRequests] = useState<DirectionChangeRequest[]>([]);
  const [assignments, setAssignments] = useState<PatientCareAssignment[]>([]);
  const [patientRequests, setPatientRequests] = useState<PatientAccessRequest[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);

  // Modal demande exceptionnelle compte de direction
  const [exceptionalTarget, setExceptionalTarget] = useState<{
    userId: string;
    label: string;
    actionType: DirectionChangeActionType;
    targetRole: 'spiritual_responsible' | 'administrator' | null;
  } | null>(null);
  const [exceptionalJustification, setExceptionalJustification] = useState('');

  // Formulaire demande exceptionnelle accès patient
  const [patTargetId, setPatTargetId] = useState('');
  const [patScopes, setPatScopes] = useState<PatientAccessScope[]>(['appointments']);
  const [patJustification, setPatJustification] = useState('');

  const loadGovernance = useCallback(async () => {
    try {
      const [auditRes, dirReqRes, patRes] = await Promise.all([
        fetchAuditLogs(60),
        fetchDirectionChangeRequests(),
        fetchPatientCareAssignments(),
      ]);
      setAuditEntries(auditRes.entries);
      setDirectionRequests(dirReqRes.requests);
      setAssignments(patRes.assignments);
      setPatientRequests(patRes.accessRequests);
      setMigrationPending(
        auditRes.migrationPending || dirReqRes.migrationPending || patRes.migrationPending
      );
    } catch {
      // Garde l'interface utilisable en mode hors migration
    }
  }, []);

  useEffect(() => {
    void loadGovernance();
  }, [loadGovernance]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter(({ profile, roles }) => {
      const normRoles = normalizeRoleList(roles);
      if (roleFilter !== 'all' && !normRoles.includes(roleFilter as OfficialRole)) return false;
      if (statusFilter !== 'all' && profile.account_status !== statusFilter) return false;
      if (!q) return true;
      return (
        (profile.full_name ?? '').toLowerCase().includes(q) ||
        (profile.email ?? '').toLowerCase().includes(q) ||
        profile.id.toLowerCase().includes(q)
      );
    });
  }, [members, search, roleFilter, statusFilter]);

  const patientMembers = useMemo(
    () => members.filter((m) => normalizeRoleList(m.roles).includes('patient')),
    [members]
  );

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.profile.id, m.profile.full_name || m.profile.email || m.profile.id.slice(0, 8));
    }
    return map;
  }, [members]);

  if (!user) return null;

  const handleToggleRole = async (targetUserId: string, role: OfficialRole, hasIt: boolean) => {
    setFeedback(null);
    if (hasIt && isProtectedDirectionRole(role)) {
      if (targetUserId === user.id) {
        setFeedback({
          kind: 'err',
          text: 'Par sécurité, vous ne pouvez pas ouvrir de procédure exceptionnelle contre votre propre compte. Un autre compte de direction doit initier et faire valider cette demande.',
        });
        return;
      }
      setExceptionalTarget({
        userId: targetUserId,
        label: memberNameById.get(targetUserId) ?? targetUserId.slice(0, 8),
        actionType: 'revoke_direction_role',
        targetRole: role as 'spiritual_responsible' | 'administrator',
      });
      setExceptionalJustification('');
      return;
    }

    setBusyId(`${targetUserId}:${role}`);
    try {
      await manageUserRoleWithAudit({
        actorId: user.id,
        targetUserId,
        role,
        operation: hasIt ? 'revoke' : 'grant',
      });
      await Promise.all([onRefreshMembers(), loadGovernance()]);
      setFeedback({
        kind: 'ok',
        text: `Rôle « ${getRoleLabel(role)} » ${hasIt ? 'retiré' : 'attribué'} et journalisé dans audit_logs.`,
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Action impossible.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (
    targetUserId: string,
    targetRoles: OfficialRole[],
    nextStatus: AccountStatus
  ) => {
    setFeedback(null);
    if (targetRoles.some((r) => isProtectedDirectionRole(r)) && nextStatus !== 'active') {
      if (targetUserId === user.id) {
        setFeedback({
          kind: 'err',
          text: 'Par sécurité, vous ne pouvez pas suspendre ou archiver votre propre compte de direction.',
        });
        return;
      }
      setExceptionalTarget({
        userId: targetUserId,
        label: memberNameById.get(targetUserId) ?? targetUserId.slice(0, 8),
        actionType:
          nextStatus === 'archived' ? 'archive_direction_account' : 'suspend_direction_account',
        targetRole: null,
      });
      setExceptionalJustification('');
      return;
    }
    setBusyId(`status:${targetUserId}`);
    try {
      await updateAccountStatusWithAudit({
        actorId: user.id,
        targetUserId,
        targetRoles,
        status: nextStatus,
      });
      await Promise.all([onRefreshMembers(), loadGovernance()]);
      setFeedback({
        kind: 'ok',
        text: `Statut du compte mis à jour (${nextStatus}) et journalisé.`,
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Action impossible.' });
    } finally {
      setBusyId(null);
    }
  };

  const submitExceptionalDirectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exceptionalTarget) return;
    setFeedback(null);
    try {
      await requestExceptionalDirectionChange({
        targetUserId: exceptionalTarget.userId,
        actionType: exceptionalTarget.actionType,
        targetRole: exceptionalTarget.targetRole,
        justification: exceptionalJustification,
      });
      setExceptionalTarget(null);
      setExceptionalJustification('');
      await loadGovernance();
      setSubTab('direction_requests');
      setFeedback({
        kind: 'ok',
        text: 'Demande exceptionnelle enregistrée. Elle exige la validation d’un autre compte de direction.',
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Échec de la demande.' });
    }
  };

  const handleReviewDirectionRequest = async (reqId: string, approve: boolean) => {
    setFeedback(null);
    try {
      await reviewExceptionalDirectionChange({
        requestId: reqId,
        approve,
        reviewNote: approve ? 'Validé après vérification collégiale.' : 'Refusé après vérification.',
      });
      await Promise.all([onRefreshMembers(), loadGovernance()]);
      setFeedback({
        kind: 'ok',
        text: approve ? 'Modification exceptionnelle exécutée et auditée.' : 'Demande rejetée.',
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Action refusée.' });
    }
  };

  const handleSubmitPatientAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await requestExceptionalPatientAccess({
        patientId: patTargetId,
        scopes: patScopes,
        justification: patJustification,
      });
      setPatTargetId('');
      setPatJustification('');
      setPatScopes(['appointments']);
      await loadGovernance();
      setFeedback({
        kind: 'ok',
        text: 'Demande d’accès exceptionnel patient journalisée (aucun accès automatique ouvert).',
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Échec de la demande.' });
    }
  };

  const toggleScope = (scope: PatientAccessScope) => {
    setPatScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#A68438] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Gouvernance RBAC · Rôle actif : {getRoleLabel(activeRole)}
          </p>
          <h2 className="text-2xl font-serif font-semibold">
            Gestion des utilisateurs, des 5 rôles &amp; de l’audit
          </h2>
          <p className="text-xs text-[#F8F6F0]/75">
            Égalité administrative complète entre Responsable spirituel et Administrateur.
            Aucun accès automatique aux dossiers patients ni aux messages privés.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void Promise.all([onRefreshMembers(), loadGovernance()])}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#A68438]/50 text-[#E7CA7C] hover:bg-[#1B4332]/60 shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Actualiser
        </button>
      </div>

      {migrationPending && (
        <div className="p-4 rounded-xl bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Migration SQL en attente de revue et validation
            </p>
            <p className="mt-0.5">
              Les tables <span className="font-mono">audit_logs</span>,{' '}
              <span className="font-mono">direction_change_requests</span> et{' '}
              <span className="font-mono">patient_care_assignments</span> seront actives dès
              l’exécution manuelle de{' '}
              <span className="font-mono">202612270001_rbac_five_roles_and_audit.sql</span>.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl border flex items-center gap-2 ${
            feedback.kind === 'ok'
              ? 'bg-[#1B4332]/10 border-[#1B4332]/40 text-[#1B4332] dark:text-[#C9E4D3]'
              : 'bg-[#8B261D]/10 border-[#8B261D]/40 text-[#8B261D] dark:text-[#F2B8B5]'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Sous-onglets */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'accounts', label: `Comptes & rôles (${members.length})`, icon: <UserCog className="w-3.5 h-3.5" /> },
          { id: 'direction_requests', label: `Comptes de direction (${directionRequests.filter((r) => r.status === 'pending').length})`, icon: <ShieldAlert className="w-3.5 h-3.5" /> },
          { id: 'patient_access', label: `Confidentialité patients (${patientRequests.filter((r) => r.status === 'pending').length})`, icon: <Lock className="w-3.5 h-3.5" /> },
          { id: 'audit', label: `Journal d’audit (${auditEntries.length})`, icon: <ClipboardList className="w-3.5 h-3.5" /> },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as typeof subTab)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium transition-colors cursor-pointer ${
              subTab === tab.id
                ? 'bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/50'
                : 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2] hover:border-[#A68438]/50'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. COMPTES & RÔLES */}
      {subTab === 'accounts' && (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher nom, e-mail, UUID…"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            >
              <option value="all">Tous les rôles</option>
              {OFFICIAL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {getRoleLabel(r)}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            >
              <option value="all">Tous les statuts</option>
              <option value="active">Actif</option>
              <option value="suspended">Suspendu</option>
              <option value="pending_verification">En vérification</option>
              <option value="archived">Archivé</option>
            </select>
          </div>

          <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
            {filteredMembers.length === 0 ? (
              <p className="py-6 text-center text-[#78655A]">Aucun compte ne correspond aux filtres.</p>
            ) : (
              filteredMembers.map(({ profile, roles }) => {
                const normRoles = normalizeRoleList(roles);
                const isProtected = normRoles.some((r) => isProtectedDirectionRole(r));
                return (
                  <div key={profile.id} className="py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                          {profile.full_name || 'Utilisateur sans nom'}
                        </span>
                        {isProtected && (
                          <span className="px-2 py-0.5 rounded bg-[#111411] text-[#E7CA7C] border border-[#A68438]/50 text-[10px] font-medium">
                            Direction protégée
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                            profile.account_status === 'active'
                              ? 'bg-[#1B4332]/12 text-[#1B4332] dark:text-[#C9E4D3]'
                              : 'bg-[#8B261D]/12 text-[#8B261D] dark:text-[#F2B8B5]'
                          }`}
                        >
                          {profile.account_status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2] truncate">
                        {profile.email ?? '—'} · <span className="font-mono">{profile.id.slice(0, 8)}</span> ·{' '}
                        {profile.auth_provider}
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex flex-wrap gap-1.5">
                        {OFFICIAL_ROLES.map((role) => {
                          const active = normRoles.includes(role);
                          const isBusy = busyId === `${profile.id}:${role}`;
                          const isSelfProtected =
                            profile.id === user.id && active && isProtectedDirectionRole(role);
                          const title = isSelfProtected
                            ? 'Par sécurité, vous ne pouvez pas retirer votre propre rôle de direction.'
                            : active && isProtectedDirectionRole(role)
                            ? 'Retrait protégé : ouvre la procédure exceptionnelle auditée (double contrôle).'
                            : ROLE_METADATA[role].description;
                          return (
                            <button
                              key={role}
                              type="button"
                              disabled={isBusy || (role === 'member' && active) || isSelfProtected}
                              onClick={() => void handleToggleRole(profile.id, role, active)}
                              title={title}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-60 ${
                                active
                                  ? ROLE_METADATA[role].accentBadgeClass
                                  : 'bg-[#F8F6F0] dark:bg-[#111411] border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A] hover:border-[#A68438]'
                              }`}
                            >
                              {active ? (
                                <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                              ) : (
                                <Plus className="w-3 h-3 shrink-0" aria-hidden="true" />
                              )}
                              <span>{ROLE_METADATA[role].shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>

                      {profile.id !== user.id && (
                        <button
                          type="button"
                          disabled={busyId === `status:${profile.id}`}
                          onClick={() =>
                            void handleStatusChange(
                              profile.id,
                              normRoles,
                              profile.account_status === 'active' ? 'suspended' : 'active'
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium shrink-0 cursor-pointer ${
                            profile.account_status === 'active'
                              ? 'border-[#8B261D]/40 text-[#8B261D] hover:bg-[#8B261D]/10'
                              : 'border-[#1B4332]/40 text-[#1B4332] hover:bg-[#1B4332]/10'
                          }`}
                        >
                          {profile.account_status === 'active' ? (
                            <>
                              <UserX className="w-3 h-3" />
                              Suspendre
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3 h-3" />
                              Réactiver
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2. PROCÉDURES EXCEPTIONNELLES DIRECTION */}
      {subTab === 'direction_requests' && (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-[#F8F6F0] dark:bg-[#111411] border border-[#A68438]/40 text-[#5C4033] dark:text-[#C9C2B2]">
            <strong className="text-[#111411] dark:text-[#F8F6F0]">Protection à quatre yeux :</strong>{' '}
            tout retrait de rôle de direction, suspension ou archivage d’un compte{' '}
            <span className="font-mono">administrator</span> /{' '}
            <span className="font-mono">spiritual_responsible</span> requiert une demande justifiée
            validée par un <em>autre</em> membre de direction. Le dernier compte actif ne peut jamais
            être retiré.
          </div>

          {directionRequests.length === 0 ? (
            <p className="py-4 text-center text-[#78655A]">Aucune demande exceptionnelle enregistrée.</p>
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
              {directionRequests.map((req) => (
                <div key={req.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                      {req.action_type}
                      {req.target_role ? ` (${getRoleLabel(req.target_role)})` : ''} · Cible :{' '}
                      {memberNameById.get(req.target_user_id) ?? req.target_user_id.slice(0, 8)}
                    </p>
                    <p className="text-[#5C4033] dark:text-[#C9C2B2]">{req.justification}</p>
                    <p className="text-[11px] text-[#78655A]">
                      Demandé par {memberNameById.get(req.requested_by) ?? req.requested_by.slice(0, 8)} ·{' '}
                      {formatGabonDateTime(req.created_at)} · Statut : <strong>{req.status}</strong>
                    </p>
                  </div>
                  {req.status === 'pending' &&
                    (req.requested_by !== user.id && req.target_user_id !== user.id ? (
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleReviewDirectionRequest(req.id, true)}
                          className="px-3 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] cursor-pointer"
                        >
                          Valider &amp; exécuter
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewDirectionRequest(req.id, false)}
                          className="px-3 py-1.5 rounded-lg border border-[#8B261D]/40 text-[#8B261D] cursor-pointer"
                        >
                          Refuser
                        </button>
                      </div>
                    ) : (
                      <span className="px-2.5 py-1 rounded-md border border-[#A68438]/40 bg-[#F8F6F0] dark:bg-[#111411] text-[11px] text-[#7A5E1D] dark:text-[#E7CA7C] shrink-0">
                        {req.target_user_id === user.id
                          ? 'Validation impossible par le compte ciblé'
                          : 'En attente d’un autre compte de direction'}
                      </span>
                    ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. CONFIDENTIALITÉ & ACCÈS PATIENT */}
      {subTab === 'patient_access' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSubmitPatientAccessRequest}
            className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Demande d’accès exceptionnel patient
            </h3>
            <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2]">
              Aucun contenu patient n’est accessible automatiquement. Toute demande reste
              soumise à validation (patient concerné ou autre direction) et expire sous 72 h max.
            </p>
            <select
              required
              value={patTargetId}
              onChange={(e) => setPatTargetId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            >
              <option value="">Sélectionner un patient…</option>
              {patientMembers.map((p) => (
                <option key={p.profile.id} value={p.profile.id}>
                  {p.profile.full_name || p.profile.email || p.profile.id.slice(0, 8)}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(SCOPE_LABELS) as PatientAccessScope[]).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => toggleScope(scope)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] cursor-pointer ${
                    patScopes.includes(scope)
                      ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                      : 'border-[#DFDAD0] dark:border-[#2C3F33]'
                  }`}
                >
                  {SCOPE_LABELS[scope]}
                </button>
              ))}
            </div>
            <textarea
              required
              rows={3}
              minLength={20}
              value={patJustification}
              onChange={(e) => setPatJustification(e.target.value)}
              placeholder="Justification précise (minimum 20 caractères)…"
              className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#111411] text-[#E7CA7C] border border-[#A68438]/60 font-medium cursor-pointer"
            >
              Soumettre la demande auditée
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-4">
            <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Autorisations d’accompagnement &amp; demandes ({assignments.length} / {patientRequests.length})
            </h3>
            <div className="space-y-2">
              {assignments.map((a) => (
                <div
                  key={a.id}
                  className="p-3 rounded-xl bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold">
                      Patient {memberNameById.get(a.patient_id) ?? a.patient_id.slice(0, 8)} →{' '}
                      {memberNameById.get(a.assigned_user_id) ?? a.assigned_user_id.slice(0, 8)}
                    </p>
                    <p className="text-[11px] text-[#78655A]">
                      Périmètres : {a.allowed_scopes.map((s) => SCOPE_LABELS[s] ?? s).join(', ')} ·
                      Consentement : {a.patient_consented ? 'Oui' : 'En attente'} · {a.status}
                    </p>
                  </div>
                  {a.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void revokePatientCareAssignment(a.id).then(loadGovernance)}
                      className="px-2.5 py-1 rounded border border-[#8B261D]/40 text-[#8B261D] cursor-pointer"
                    >
                      Révoquer
                    </button>
                  )}
                </div>
              ))}
              {patientRequests.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl border border-[#A68438]/40 bg-[#FFFFFF] dark:bg-[#161B16] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold">
                      Demande exceptionnelle · {memberNameById.get(r.patient_id) ?? r.patient_id.slice(0, 8)} ·{' '}
                      <span className="text-[#A68438]">{r.status}</span>
                    </p>
                    <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">{r.justification}</p>
                  </div>
                  {r.status === 'pending' && r.actor_id !== user.id && (
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void reviewExceptionalPatientAccess({
                            requestId: r.id,
                            approve: true,
                            reviewNote: 'Accordé temporairement (24h).',
                            durationHours: 24,
                          }).then(loadGovernance)
                        }
                        className="px-2.5 py-1 rounded bg-[#1B4332] text-[#F8F6F0] cursor-pointer"
                      >
                        Approuver 24h
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void reviewExceptionalPatientAccess({
                            requestId: r.id,
                            approve: false,
                            reviewNote: 'Refusé.',
                          }).then(loadGovernance)
                        }
                        className="px-2.5 py-1 rounded border border-[#8B261D]/40 text-[#8B261D] cursor-pointer"
                      >
                        Refuser
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. JOURNAL D'AUDIT IMMUABLE */}
      {subTab === 'audit' && (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-3">
          {auditEntries.length === 0 ? (
            <p className="py-6 text-center text-[#78655A]">Aucune entrée d’audit enregistrée pour le moment.</p>
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
              {auditEntries.map((entry) => (
                <div key={entry.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
                      <span>{entry.action}</span>
                      {entry.is_exceptional && (
                        <span className="px-1.5 py-0.5 rounded bg-[#A68438]/20 text-[#7A5E1D] dark:text-[#E7CA7C] text-[10px]">
                          Exceptionnel
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2]">
                      Ressource : {entry.resource_type} · Acteur :{' '}
                      {entry.actor_id ? memberNameById.get(entry.actor_id) ?? entry.actor_id.slice(0, 8) : 'système'}
                      {entry.target_user_id
                        ? ` → Cible : ${memberNameById.get(entry.target_user_id) ?? entry.target_user_id.slice(0, 8)}`
                        : ''}
                    </p>
                    {entry.justification && (
                      <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2] italic">
                        « {entry.justification} »
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-[#78655A] shrink-0">
                    {formatGabonDateTime(entry.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal demande exceptionnelle compte de direction */}
      {exceptionalTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={submitExceptionalDirectionRequest}
            className="w-full max-w-lg rounded-2xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/60 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-[#A68438]" />
              Procédure exceptionnelle protégée
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
              Cible : <strong>{exceptionalTarget.label}</strong> ({exceptionalTarget.actionType}
              {exceptionalTarget.targetRole ? ` · ${getRoleLabel(exceptionalTarget.targetRole)}` : ''}).
              Un autre membre de direction devra approuver cette demande (principe des quatre yeux).
            </p>
            <textarea
              required
              rows={4}
              minLength={20}
              value={exceptionalJustification}
              onChange={(e) => setExceptionalJustification(e.target.value)}
              placeholder="Justification formelle et traçable (minimum 20 caractères)…"
              className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExceptionalTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#111411] text-[#E7CA7C] border border-[#A68438]/60 font-medium cursor-pointer"
              >
                Soumettre au double contrôle
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
