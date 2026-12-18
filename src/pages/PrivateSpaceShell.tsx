import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface PrivateSpaceShellProps {
  space: 'client' | 'patient' | 'video' | 'admin';
}

export const PrivateSpaceShell: React.FC<PrivateSpaceShellProps> = ({ space }) => {
  const { profile, roles, migrationPending } = useAuth();

  const labels = {
    client: 'MUNE NDAHU MAHANG · Espace Membre',
    patient: 'MUNE NDAHU MAHANG · Espace Patient Confidentiel',
    video: 'MUNE NDAHU MAHANG · Consultation en Visioconférence',
    admin: 'MUNE NDAHU MAHANG · Espace Responsable Spirituel & Administration',
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-12">
      <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 sm:p-8 space-y-5">
        <div className="inline-flex items-center gap-2 text-xs text-[#1B4332] font-medium">
          <Lock className="w-4 h-4" />
          <span>Accès privé authentifié · Contrôle RBAC actif</span>
        </div>

        <h1 className="text-3xl font-serif font-semibold text-[#111411]">{labels[space]}</h1>

        <div className="p-4 bg-[#F8F6F0] border border-[#DFDAD0] rounded-lg flex flex-wrap items-center justify-between gap-4 text-xs text-[#5C4033]">
          <div className="flex items-center gap-2.5">
            <User className="w-4 h-4 text-[#1B4332]" />
            <span>
              Connecté en tant que{' '}
              <strong className="text-[#111411]">{profile?.email ?? 'Compte vérifié'}</strong> ·
              Rôles actifs : <strong className="text-[#111411]">{roles.join(', ')}</strong>
            </span>
          </div>
          <Link
            to="/espace-client"
            className="text-[#1B4332] font-medium hover:underline"
          >
            Revenir à Mon espace membre →
          </Link>
        </div>

        {space === 'admin' && (
          <div className="p-4 bg-[#EFECE4] border border-[#DFDAD0] rounded-lg flex items-start gap-2.5 text-xs text-[#5C4033]">
            <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Cet espace d’administration est strictement réservé aux comptes disposant du rôle{' '}
              <span className="font-mono text-[#111411]">administrator</span> ou{' '}
              <span className="font-mono text-[#111411]">responsible</span> dans{' '}
              <span className="font-mono text-[#111411]">public.user_roles</span>. Aucun rôle
              administrateur n’est jamais accordé côté navigateur.
            </p>
          </div>
        )}

        {migrationPending && (
          <p className="text-xs text-[#8B261D]">
            Note : les tables SQL de la plateforme doivent être exécutées dans Supabase pour
            activer l’ensemble des opérations persistantes.
          </p>
        )}
      </div>
    </div>
  );
};
