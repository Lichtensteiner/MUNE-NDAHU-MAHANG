import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  FileCheck,
  Lock,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { CitragLogo } from '../CitragMedia';
import { AnimatedCounter, TEMPLE_EASE } from '../MotionPrimitives';

interface MockupProps {
  isMobile: boolean;
}

type AdminTab = 'kpi' | 'users' | 'appointments' | 'finances' | 'events' | 'contents' | 'settings';

export const Mockup6Admin: React.FC<MockupProps> = ({ isMobile }) => {
  const [tab, setTab] = useState<AdminTab>('kpi');
  const [adminPersona, setAdminPersona] = useState<'admin_tech' | 'papa_eli'>('admin_tech');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const menu: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'kpi', label: 'Vue d’ensemble', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'users', label: 'Utilisateurs & Rôles', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'appointments', label: 'Rendez-vous', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'finances', label: 'Paiements & Reçus', icon: <CreditCard className="w-3.5 h-3.5" /> },
    { id: 'events', label: 'Événements', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'contents', label: 'Contenus & Validation', icon: <FileCheck className="w-3.5 h-3.5" /> },
    { id: 'settings', label: 'Audit & Paramètres', icon: <Settings className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="bg-[#F8F6F0] min-h-[700px] flex flex-col">
      {/* En-tête C.I.T.R.A.G. Administration */}
      <div className="bg-[#111411] text-[#F8F6F0] border-b border-[#253B2F] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CitragLogo className="w-9 h-9" />
          <div className="leading-tight">
            <span className="block font-serif text-base font-semibold">
              C.I.T.R.A.B. · Administration &amp; Gouvernance
            </span>
            <span className="block text-[11px] text-[#A68438]">
              Séparation RLS : Administrateur Technique vs Responsable Spirituel
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#1A221B] rounded-md border border-[#2C3F33]">
          <button
            type="button"
            onClick={() => {
              setAdminPersona('admin_tech');
              setActionNotice(null);
            }}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
              adminPersona === 'admin_tech' ? 'bg-[#F8F6F0] text-[#111411]' : 'text-[#F8F6F0]/75'
            }`}
          >
            Admin Technique
          </button>
          <button
            type="button"
            onClick={() => {
              setAdminPersona('papa_eli');
              setActionNotice(null);
            }}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
              adminPersona === 'papa_eli' ? 'bg-[#1B4332] text-[#F8F6F0]' : 'text-[#F8F6F0]/75'
            }`}
          >
            Papa Eli (Responsable)
          </button>
        </div>
      </div>

      <div className={`flex-1 flex ${isMobile ? 'flex-col' : 'flex-row'}`}>
        <aside className={`${isMobile ? 'border-b border-[#DFDAD0] bg-[#EFECE4]/60 p-2 flex gap-1.5 overflow-x-auto' : 'w-56 border-r border-[#DFDAD0] bg-[#EFECE4]/40 p-4 space-y-1 shrink-0'}`}>
          {menu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setActionNotice(null);
              }}
              className={`flex items-center gap-2 px-3 py-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isMobile ? 'min-h-[40px]' : 'w-full text-left'
              } ${
                tab === item.id
                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                  : 'text-[#5C4033] hover:bg-[#FFFFFF] hover:text-[#111411]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </aside>

        <main className="flex-1 p-5 sm:p-8 space-y-6">
          {/* Bandeau de contrôle RLS */}
          {adminPersona === 'admin_tech' ? (
            <div className="bg-[#EFECE4] border border-[#DFDAD0] rounded-md p-3.5 flex items-start gap-2.5 text-xs text-[#5C4033]">
              <Lock className="w-4 h-4 text-[#8B261D] shrink-0 mt-0.5" />
              <span>
                Profil <strong>Administrateur Technique</strong> : gestion des utilisateurs, tarifs, paiements et créneaux.
                Accès bloqué par RLS sur <code>patient_records</code>, <code>consultation_results</code> et <code>private_messages</code>.
              </span>
            </div>
          ) : (
            <div className="bg-[#EFECE4] border border-[#1B4332]/30 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-[#1B4332]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Profil <strong>Papa Eli / Responsable spirituel habilité</strong> : examen des demandes de consultation,
                accès aux dossiers autorisés, dépôt des résultats et validation des contenus traditionnels.
              </span>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${tab}-${adminPersona}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: TEMPLE_EASE }}
              className="space-y-6"
            >
              {tab === 'kpi' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                        Vue d’ensemble (Données maquette)
                      </h2>
                      <p className="text-xs text-[#5C4033]">
                        Les compteurs animés seront branchés sur les requêtes SQL réelles en Phase 5.
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[#78655A]">Aperçu maquette</span>
                  </div>
                  <div className={`grid gap-4 ${isMobile ? 'grid-cols-2' : 'grid-cols-4'}`}>
                    {[
                      { label: 'Utilisateurs (exemple)', val: 24 },
                      { label: 'Rendez-vous (exemple)', val: 8 },
                      { label: 'Paiements vérifiés', val: 12 },
                      { label: 'Événements', val: 2 },
                    ].map((kpi) => (
                      <motion.div
                        key={kpi.label}
                        whileHover={{ y: -2 }}
                        className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4"
                      >
                        <p className="text-xs text-[#78655A]">{kpi.label}</p>
                        <p className="mt-1 text-2xl font-serif font-semibold text-[#111411]">
                          <AnimatedCounter target={kpi.val} />
                        </p>
                      </motion.div>
                    ))}
                  </div>
                </>
              )}

              {tab === 'users' && (
                <div className="space-y-4">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Utilisateurs, rôles et MFA
                  </h2>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#DFDAD0] bg-[#EFECE4]/60 text-[#5C4033]">
                          <th className="py-2.5 px-4">Rôle</th>
                          <th className="py-2.5 px-4">MFA requise</th>
                          <th className="py-2.5 px-4">Dossiers patients</th>
                          <th className="py-2.5 px-4 text-right">Attribution</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE4]">
                        <tr>
                          <td className="py-3 px-4 font-mono">responsable_spirituel</td>
                          <td className="py-3 px-4">Obligatoire (TOTP)</td>
                          <td className="py-3 px-4 text-[#1B4332] font-medium">Autorisé (nominatif)</td>
                          <td className="py-3 px-4 text-right">Edge Function serveur</td>
                        </tr>
                        <tr>
                          <td className="py-3 px-4 font-mono">admin_tech</td>
                          <td className="py-3 px-4">Obligatoire (TOTP)</td>
                          <td className="py-3 px-4 text-[#8B261D] font-medium">Bloqué par RLS</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setActionNotice('Opération tracée dans access_audit_logs.')}
                              className="text-[#1B4332] hover:underline cursor-pointer"
                            >
                              Gérer
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {actionNotice && <p className="text-xs text-[#1B4332]">{actionNotice}</p>}
                </div>
              )}

              {tab === 'appointments' && (
                <div className="space-y-4">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Gestion des rendez-vous
                  </h2>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="text-sm font-medium text-[#111411]">Demande #RDV-MAQUETTE · Distanciel</p>
                      <p className="text-[#78655A]">
                        {adminPersona === 'admin_tech'
                          ? 'Détail confidentiel masqué (RLS) · Gestion horaire uniquement'
                          : 'Dossier patient accessible pour examen et décision'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setActionNotice('Rendez-vous accepté · Notification envoyée.')}
                        className="px-3 py-1.5 bg-[#1B4332] text-[#F8F6F0] rounded cursor-pointer"
                      >
                        Accepter
                      </button>
                      <button
                        type="button"
                        onClick={() => setActionNotice('Demande reportée.')}
                        className="px-3 py-1.5 border border-[#DFDAD0] rounded cursor-pointer"
                      >
                        Reporter
                      </button>
                    </div>
                  </div>
                  {actionNotice && <p className="text-xs text-[#1B4332]">{actionNotice}</p>}
                </div>
              )}

              {tab === 'finances' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Paiements, tarifs FCFA &amp; espèces Ntoum
                    </h2>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() =>
                        setActionNotice(
                          'Aperçu maquette : record-cash-payment appelé → reçu généré et inscrit dans access_audit_logs.'
                        )
                      }
                      className="px-3.5 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                    >
                      Enregistrer espèces (Ntoum)
                    </motion.button>
                  </div>
                  <p className="text-xs text-[#5C4033]">
                    Aucun tarif inventé : la grille tarifaire officielle en FCFA sera saisie ici après validation par Papa Eli.
                  </p>
                  {actionNotice && <p className="text-xs text-[#1B4332]">{actionNotice}</p>}
                </div>
              )}

              {tab === 'events' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-2 text-xs text-[#5C4033]">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">Événements</h2>
                  <p>Création, capacité d’accueil à Ntoum et suivi des inscriptions clients.</p>
                </div>
              )}

              {tab === 'contents' && (
                <div className="space-y-4">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Validation des contenus traditionnels et galerie
                  </h2>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="text-sm font-medium text-[#111411]">Texte : Histoire et lignée du temple</p>
                      <p className="text-[#78655A]">Statut : En attente de validation par Papa Eli</p>
                    </div>
                    {adminPersona === 'papa_eli' ? (
                      <button
                        type="button"
                        onClick={() => setActionNotice('Contenu validé et publié sur le site public.')}
                        className="px-3 py-1.5 bg-[#1B4332] text-[#F8F6F0] rounded cursor-pointer"
                      >
                        Valider pour publication
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#A68438]">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Réservé à Papa Eli
                      </span>
                    )}
                  </div>
                  {actionNotice && <p className="text-xs text-[#1B4332]">{actionNotice}</p>}
                </div>
              )}

              {tab === 'settings' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-2 text-xs text-[#5C4033]">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Journal d’activité &amp; Paramètres
                  </h2>
                  <p>
                    Journal immuable <code>access_audit_logs</code>, sauvegardes PostgreSQL et suivi conformité Loi n°025/2023.
                  </p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
};
