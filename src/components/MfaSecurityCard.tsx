import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

interface TotpFactorSummary {
  id: string;
  friendly_name?: string;
  status: string;
}

export const MfaSecurityCard: React.FC = () => {
  const [aalLevel, setAalLevel] = useState<'aal1' | 'aal2' | 'unknown'>('unknown');
  const [factors, setFactors] = useState<TotpFactorSummary[]>([]);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [enrollFactorId, setEnrollFactorId] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadMfaStatus = useCallback(async () => {
    if (!supabase) return;
    try {
      const [aalRes, factorsRes] = await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.auth.mfa.listFactors(),
      ]);
      const level = aalRes.data?.currentLevel;
      const nextLevel: 'aal1' | 'aal2' | 'unknown' =
        level === 'aal2' ? 'aal2' : level === 'aal1' ? 'aal1' : 'unknown';
      setAalLevel(nextLevel);
      const totp = (factorsRes.data?.totp ?? []) as TotpFactorSummary[];
      setFactors(totp);
    } catch {
      setAalLevel('unknown');
    }
  }, []);

  useEffect(() => {
    void loadMfaStatus();
  }, [loadMfaStatus]);

  const handleStartEnroll = async () => {
    if (!supabase) return;
    setFeedback(null);
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `MUNE-NDAHU-MAHANG-${new Date().toISOString().slice(0, 10)}`,
      });
      if (error) throw error;
      setEnrollFactorId(data.id);
      // Rendu sécurisé de l'image SVG encodée en data:image/svg+xml uniquement via balise <img> (jamais innerHTML)
      const qrCode = data.totp?.qr_code ?? '';
      if (qrCode.startsWith('data:image/svg+xml')) {
        setQrSvg(qrCode);
      } else {
        setQrSvg(null);
      }
      setManualSecret(data.totp?.secret ?? null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Activation MFA indisponible (vérifiez que TOTP MFA est activé dans Supabase Auth).',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !enrollFactorId) return;
    const cleanCode = otpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setFeedback({ type: 'err', text: 'Saisissez un code à 6 chiffres.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const challengeRes = await supabase.auth.mfa.challenge({ factorId: enrollFactorId });
      if (challengeRes.error) throw challengeRes.error;

      const verifyRes = await supabase.auth.mfa.verify({
        factorId: enrollFactorId,
        challengeId: challengeRes.data.id,
        code: cleanCode,
      });
      if (verifyRes.error) throw verifyRes.error;

      setEnrollFactorId(null);
      setQrSvg(null);
      setManualSecret(null);
      setOtpCode('');
      await loadMfaStatus();
      setFeedback({
        type: 'ok',
        text: 'Authentification multifacteur (MFA / TOTP) activée et vérifiée (niveau AAL2).',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Code de vérification invalide ou expiré.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFactor = async (factorId: string) => {
    if (!supabase) return;
    setBusy(true);
    setFeedback(null);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      await loadMfaStatus();
      setFeedback({ type: 'ok', text: 'Facteur MFA retiré de votre compte.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de retirer ce facteur MFA.',
      });
    } finally {
      setBusy(false);
    }
  };

  const verifiedCount = factors.filter((f) => f.status === 'verified').length;

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#A68438]" />
            Authentification multifacteur (MFA / TOTP) — Comptes privilégiés
          </h3>
          <p className="text-[#5C4033] dark:text-[#D5CFC2]">
            Protégez votre accès administrateur ou responsable spirituel avec une application
            d’authentification (Google Authenticator, Authy, 1Password).
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md border font-medium ${
            aalLevel === 'aal2' || verifiedCount > 0
              ? 'border-[#1B4332]/40 text-[#1B4332] dark:text-[#6EE7B7]'
              : 'border-[#A68438]/50 text-[#A68438]'
          }`}
        >
          {aalLevel === 'aal2' || verifiedCount > 0 ? (
            <>
              <ShieldCheck className="w-3.5 h-3.5" /> MFA configurée ({aalLevel.toUpperCase()})
            </>
          ) : (
            <>
              <ShieldAlert className="w-3.5 h-3.5" /> Recommandé ({aalLevel.toUpperCase()})
            </>
          )}
        </span>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'border-[#1B4332]/40 text-[#1B4332] dark:text-[#6EE7B7]'
              : 'border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5]'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {factors.length > 0 && (
        <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
          {factors.map((f) => (
            <div key={f.id} className="py-2.5 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  {f.friendly_name || 'Application TOTP'}
                </p>
                <p className="text-[11px] text-[#78655A] dark:text-[#A8A095]">
                  Statut : {f.status}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemoveFactor(f.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#8B261D]/30 text-[#8B261D] dark:text-[#FCA5A5] rounded cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> Retirer
              </button>
            </div>
          ))}
        </div>
      )}

      {!enrollFactorId ? (
        <button
          type="button"
          disabled={busy || !supabase}
          onClick={() => void handleStartEnroll()}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer disabled:opacity-50"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {verifiedCount > 0 ? 'Ajouter un second facteur MFA' : 'Activer la double authentification (MFA)'}
        </button>
      ) : (
        <form onSubmit={handleVerifyEnroll} className="space-y-3 pt-2 border-t border-[#EFECE4] dark:border-[#2C3F33]">
          <p className="text-[#5C4033] dark:text-[#D5CFC2]">
            Scannez ce QR code avec votre application d’authentification, puis saisissez le code à
            6 chiffres affiché :
          </p>
          {qrSvg && (
            <div className="bg-[#FFFFFF] p-3 rounded-lg inline-block border border-[#DFDAD0]">
              <img src={qrSvg} alt="QR Code MFA TOTP" className="w-40 h-40" />
            </div>
          )}
          {manualSecret && (
            <p className="text-[11px] text-[#78655A] dark:text-[#A8A095]">
              Clé de configuration manuelle (à ne jamais partager) :{' '}
              <span className="font-mono text-[#111411] dark:text-[#F8F6F0] select-all">
                {manualSecret}
              </span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="w-36 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] font-mono tracking-widest text-center"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer disabled:opacity-50"
            >
              Vérifier et activer
            </button>
            <button
              type="button"
              onClick={() => {
                setEnrollFactorId(null);
                setQrSvg(null);
                setManualSecret(null);
              }}
              className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md cursor-pointer"
            >
              Annuler
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
