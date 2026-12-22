import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  archiveUserAccount,
  permanentlyDeleteUserAccount,
  previewUserDeletion,
} from '../../services/adminService';
import type { AdminMemberSummary, UserDeletionPreview, UserDeletionResult } from '../../types/domain';
import { formatMemberNumber } from '../../utils/formatters';

interface UserDeletionModalProps {
  member: AdminMemberSummary;
  onClose: () => void;
  onCompleted: (result: UserDeletionResult, message: string) => Promise<void> | void;
}

const IMPACT_LABELS: Array<{ key: keyof UserDeletionPreview['impact']; label: string }> = [
  { key: 'accompaniment_requests', label: 'Demandes d’accompagnement' },
  { key: 'appointments', label: 'Rendez-vous' },
  { key: 'patient_records', label: 'Dossiers d’accompagnement' },
  { key: 'private_messages', label: 'Messages privés (direction spirituelle)' },
  { key: 'chat_messages', label: 'Messages instantanés' },
  { key: 'post_comments', label: 'Commentaires communautaires' },
  { key: 'community_reviews', label: 'Avis communautaires' },
  { key: 'activity_logs', label: 'Entrées d’activité' },
];

export const UserDeletionModal: React.FC<UserDeletionModalProps> = ({
  member,
  onClose,
  onCompleted,
}) => {
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<UserDeletionPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [showPermanent, setShowPermanent] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [submitting, setSubmitting] = useState<'archive' | 'permanent' | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    previewUserDeletion(member.profile.id)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Impossible de charger l’aperçu des conséquences depuis le serveur.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [member.profile.id]);

  const expectedText = preview?.expectedPermanentConfirmation ?? member.profile.email ?? 'SUPPRIMER';
  const permanentConfirmed = confirmInput.trim().toLowerCase() === expectedText.trim().toLowerCase();

  const handleArchive = async () => {
    setSubmitting('archive');
    setError(null);
    try {
      const res = await archiveUserAccount(member.profile.id, reason);
      const msg = res.warning
        ? `Compte archivé logiquement. ${res.warning}`
        : 'Compte archivé logiquement : connexion bloquée, historiques intégralement préservés.';
      await onCompleted(res, msg);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’archivage.');
    } finally {
      setSubmitting(null);
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentConfirmed) return;
    setSubmitting('permanent');
    setError(null);
    try {
      const res = await permanentlyDeleteUserAccount(member.profile.id, confirmInput.trim(), reason);
      const msg = res.warning
        ? `Compte supprimé définitivement. ${res.warning}`
        : 'Compte supprimé définitivement et opération journalisée dans l’audit.';
      await onCompleted(res, msg);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la suppression définitive.');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-deletion-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410]">
          <div className="space-y-1">
            <h3
              id="user-deletion-modal-title"
              className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]"
            >
              Archivage ou suppression du compte
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
              <span className="font-mono text-[#1B4332] dark:text-[#A68438] font-medium">
                {formatMemberNumber(member.profile.member_number)}
              </span>{' '}
              · {member.profile.full_name || 'Membre sans nom'} ({member.profile.email || 'sans e-mail'})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md text-[#5C4033] dark:text-[#D5CFC2] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-[#5C4033] dark:text-[#D5CFC2]">
              <Loader2 className="w-4 h-4 animate-spin text-[#1B4332] dark:text-[#A68438]" />
              Analyse des conséquences en cours côté serveur…
            </div>
          ) : (
            <>
              {error && (
                <div className="rounded-lg border border-[#8B261D]/40 bg-[#8B261D]/5 p-3 text-[#8B261D] dark:text-[#FCA5A5] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {preview && (
                <>
                  {!preview.canProceed && preview.blockingReason && (
                    <div className="rounded-lg border border-[#8B261D]/40 bg-[#8B261D]/10 p-3.5 text-[#8B261D] dark:text-[#FCA5A5] flex items-start gap-2.5">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-semibold">Action bloquée par sécurité</p>
                        <p>{preview.blockingReason}</p>
                      </div>
                    </div>
                  )}

                  <div className="rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                        Données liées identifiées ({preview.totalHistoricalRecords} enregistrement(s))
                      </span>
                      {preview.target.is_direction && (
                        <span className="px-2 py-0.5 rounded-full bg-[#A68438]/15 text-[#A68438] border border-[#A68438]/30 font-medium text-[10px]">
                          Compte de direction
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                      {IMPACT_LABELS.map(({ key, label }) => {
                        const val = preview.impact[key] ?? 0;
                        return (
                          <div key={key} className="flex items-center justify-between border-b border-[#EFECE4] dark:border-[#233228] pb-1">
                            <span className="text-[#5C4033] dark:text-[#D5CFC2]">{label}</span>
                            <span className={`font-mono font-semibold tabular-nums ${val > 0 ? 'text-[#A68438]' : 'text-[#78655A]'}`}>
                              {val}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2] pt-1">
                      <strong>Recommandation :</strong> privilégiez l’<strong>archivage logique</strong> afin de bloquer l’accès au compte tout en préservant intégralement les demandes, rendez-vous, messages et historiques d’audit.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2]">
                      Motif (enregistré dans le journal d’audit)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Ex. : demande de désactivation du membre, compte en doublon…"
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                    />
                  </div>

                  {preview.canProceed && (
                    <div className="space-y-3 pt-1">
                      <button
                        type="button"
                        disabled={submitting !== null}
                        onClick={() => void handleArchive()}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#1B4332] hover:bg-[#153528] text-[#F8F6F0] font-medium transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {submitting === 'archive' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Archive className="w-4 h-4 text-[#A68438]" />
                        )}
                        Archiver le compte (recommandé — préserve l’historique)
                      </button>

                      <div className="border-t border-[#EFECE4] dark:border-[#2C3F33] pt-3">
                        <button
                          type="button"
                          onClick={() => setShowPermanent((v) => !v)}
                          className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5] underline cursor-pointer font-medium"
                        >
                          {showPermanent
                            ? 'Masquer l’option de suppression définitive'
                            : 'Procéder à une suppression définitive (irréversible)'}
                        </button>

                        {showPermanent && (
                          <div className="mt-3 rounded-lg border border-[#8B261D]/40 bg-[#8B261D]/5 p-4 space-y-3">
                            <p className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5]">
                              <strong>Attention :</strong> la suppression définitive efface le compte Auth et entraîne la suppression en cascade de ses données liées ({preview.totalHistoricalRecords} enregistrement(s)). Le numéro <strong>{formatMemberNumber(member.profile.member_number)}</strong> ne sera jamais réattribué.
                            </p>
                            <div className="space-y-1">
                              <label className="block text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                                Pour confirmer, saisissez exactement :{' '}
                                <span className="font-mono font-semibold text-[#111411] dark:text-[#F8F6F0]">
                                  {expectedText}
                                </span>
                              </label>
                              <input
                                type="text"
                                value={confirmInput}
                                onChange={(e) => setConfirmInput(e.target.value)}
                                placeholder={expectedText}
                                className="w-full px-3 py-2 border border-[#8B261D]/40 rounded-md bg-[#FFFFFF] dark:bg-[#101410] dark:text-[#F8F6F0] font-mono text-xs"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={!permanentConfirmed || submitting !== null}
                              onClick={() => void handlePermanentDelete()}
                              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#8B261D] hover:bg-[#701D16] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-40"
                            >
                              {submitting === 'permanent' ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                              Supprimer définitivement ce compte
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#EFECE4] dark:border-[#2C3F33] flex justify-end bg-[#F8F6F0] dark:bg-[#101410]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
