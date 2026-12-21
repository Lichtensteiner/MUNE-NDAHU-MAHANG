import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  changePasswordWithVerification,
  inspectLinkedAuthMethods,
  requestPasswordReset,
  setPasswordForCurrentUser,
} from '../services/authService';
import { supabase } from '../services/supabaseClient';
import { MIN_PASSWORD_LENGTH } from '../utils/validation';
import { PasswordField, PasswordStrengthMeter } from './PasswordControls';

export const PasswordSecurityCard: React.FC = () => {
  const { user, profile, isSupabaseReady, refreshMemberData } = useAuth();
  const [freshUser, setFreshUser] = useState<User | null>(null);
  const activeUser = freshUser ?? user;

  const linkedMethods = useMemo(() => inspectLinkedAuthMethods(activeUser), [activeUser]);
  const [localEmailConfigured, setLocalEmailConfigured] = useState(false);
  const hasPasswordConfigured = linkedMethods.hasEmailIdentity || localEmailConfigured;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!user) return null;

  const accountEmail = activeUser?.email ?? profile?.email ?? '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!isSupabaseReady) {
      setErrorMsg('Le service d’authentification Supabase n’est pas disponible actuellement.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }

    setSubmitting(true);
    try {
      if (hasPasswordConfigured) {
        await changePasswordWithVerification({
          email: accountEmail,
          currentPassword,
          newPassword,
          confirmPassword,
          signOutOthers,
        });
        setSuccessMsg(
          signOutOthers
            ? 'Votre mot de passe a été modifié avec succès et vos autres appareils ont été déconnectés.'
            : 'Votre mot de passe a été modifié avec succès.'
        );
      } else {
        await setPasswordForCurrentUser({
          newPassword,
          confirmPassword,
          signOutOthers,
        });
        setLocalEmailConfigured(true);
        setSuccessMsg(
          linkedMethods.hasGoogleIdentity
            ? 'Mot de passe personnel configuré avec succès sur ce même compte. Vous pouvez désormais vous connecter avec Google ou avec votre adresse e-mail et ce mot de passe.'
            : 'Votre mot de passe personnel a été défini avec succès.'
        );
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');

      if (supabase) {
        const { data } = await supabase.auth.getUser();
        if (data.user) {
          setFreshUser(data.user);
        }
      }
      await refreshMemberData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de mettre à jour votre mot de passe pour le moment.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetLink = async () => {
    if (!accountEmail) {
      setErrorMsg('Aucune adresse e-mail n’est associée à ce compte.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setSendingReset(true);
    try {
      await requestPasswordReset(accountEmail);
      setSuccessMsg(
        `Un lien sécurisé de réinitialisation vient d’être envoyé à ${accountEmail} si le service d’e-mail Supabase est actif.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Envoi du lien de réinitialisation impossible.'
      );
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
              Sécurité et mot de passe
            </h2>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
              {hasPasswordConfigured
                ? 'Modifiez votre mot de passe personnel après vérification de votre mot de passe actuel.'
                : 'Définissez un mot de passe personnel pour pouvoir aussi vous connecter par e-mail, sans perdre votre accès Google ni créer de compte en double.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1B4332] dark:text-[#7FB79A] shrink-0">
            <Lock className="w-3.5 h-3.5" />
            Géré par Supabase Auth
          </span>
        </div>

        {/* Méthodes d'authentification liées au compte */}
        <div className="rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] p-4 space-y-2.5 text-xs">
          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Méthodes de connexion associées à ce compte
          </p>
          <div className="flex flex-wrap gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck
                className={`w-4 h-4 ${
                  linkedMethods.hasGoogleIdentity
                    ? 'text-[#1B4332] dark:text-[#7FB79A]'
                    : 'text-[#78655A]/50'
                }`}
              />
              <span>
                Google OAuth :{' '}
                <strong className="text-[#111411] dark:text-[#F8F6F0]">
                  {linkedMethods.hasGoogleIdentity ? 'Actif' : 'Non lié'}
                </strong>
              </span>
            </span>
            <span className="text-[#DFDAD0] dark:text-[#2C3F33]" aria-hidden="true">
              |
            </span>
            <span className="inline-flex items-center gap-2">
              <Mail
                className={`w-4 h-4 ${
                  hasPasswordConfigured
                    ? 'text-[#1B4332] dark:text-[#7FB79A]'
                    : 'text-[#A68438]'
                }`}
              />
              <span>
                E-mail &amp; mot de passe :{' '}
                <strong className="text-[#111411] dark:text-[#F8F6F0]">
                  {hasPasswordConfigured ? 'Configuré' : 'Aucun mot de passe défini'}
                </strong>
              </span>
            </span>
          </div>
          {accountEmail && (
            <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] break-all">
              Adresse du compte : <span className="font-mono">{accountEmail}</span>
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {hasPasswordConfigured && (
            <PasswordField
              label="Mot de passe actuel"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              required
              minLength={1}
              placeholder="Saisissez votre mot de passe actuel"
              headerRight={
                <button
                  type="button"
                  disabled={sendingReset}
                  onClick={() => void handleSendResetLink()}
                  className="text-[11px] text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {sendingReset ? 'Envoi du lien…' : 'Mot de passe actuel oublié ?'}
                </button>
              }
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <PasswordField
              label={hasPasswordConfigured ? 'Nouveau mot de passe' : 'Mot de passe personnel'}
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              placeholder={`${MIN_PASSWORD_LENGTH} caractères minimum`}
            />
            <PasswordField
              label="Confirmer le mot de passe"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              placeholder="Retapez le mot de passe"
            />
          </div>

          <PasswordStrengthMeter password={newPassword} confirmPassword={confirmPassword} />

          <label className="flex items-start gap-2.5 text-xs text-[#5C4033] dark:text-[#C9C2B2] cursor-pointer">
            <input
              type="checkbox"
              checked={signOutOthers}
              onChange={(e) => setSignOutOthers(e.target.checked)}
              className="mt-0.5 accent-[#1B4332]"
            />
            <span>
              Déconnecter mes autres appareils et navigateurs après la mise à jour (recommandé).
            </span>
          </label>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 bg-[#EFECE4] dark:bg-[#111411] border border-[#8B261D]/40 rounded-md text-xs text-[#8B261D] dark:text-[#F2B8B5] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3 bg-[#EFECE4] dark:bg-[#111411] border border-[#1B4332]/40 rounded-md text-xs text-[#1B4332] dark:text-[#7FB79A] flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !isSupabaseReady}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Lock className="w-3.5 h-3.5" />
            {submitting
              ? 'Enregistrement sécurisé…'
              : hasPasswordConfigured
              ? 'Modifier mon mot de passe'
              : 'Définir mon mot de passe'}
          </button>
        </form>
      </div>

      <div className="bg-[#EFECE4] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex items-start gap-3 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
        <ShieldCheck className="w-4 h-4 text-[#1B4332] dark:text-[#A68438] shrink-0 mt-0.5" />
        <div className="space-y-1 leading-relaxed">
          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Protection des identifiants — MUNE NDAHU MAHANG (C.I.T.R.A.B.)
          </p>
          <p>
            Votre mot de passe est chiffré et vérifié exclusivement par Supabase Auth. Il n’est
            jamais enregistré dans votre fiche membre, dans le navigateur ni dans l’historique
            d’activité. Les comptes créés avec Google conservent leur identifiant, leurs rôles et
            leurs données existantes après l’ajout d’un mot de passe.
          </p>
        </div>
      </div>
    </div>
  );
};
