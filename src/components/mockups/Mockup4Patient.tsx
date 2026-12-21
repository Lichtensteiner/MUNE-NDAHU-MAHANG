import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  ClipboardList,
  FileLock2,
  History,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { CitragLogo, NgombiHarpPhoto } from '../CitragMedia';
import { TEMPLE_EASE } from '../MotionPrimitives';

interface MockupProps {
  isMobile: boolean;
}

type PatientTab =
  | 'dashboard'
  | 'questionnaire'
  | 'booking'
  | 'history'
  | 'guidelines'
  | 'documents'
  | 'messages';

export const Mockup4Patient: React.FC<MockupProps> = ({ isMobile }) => {
  const [tab, setTab] = useState<PatientTab>('dashboard');
  const [mode, setMode] = useState<'in_person' | 'remote'>('remote');
  const [notice, setNotice] = useState<string | null>(null);
  const [messages, setMessages] = useState([
    {
      sender: 'Responsable habilité · C.I.T.R.A.B.',
      time: 'Hier, 16:40',
      text: 'Votre demande a bien été transmise. Merci de consulter vos consignes avant l’échange.',
    },
    {
      sender: 'Vous (Patient)',
      time: 'Aujourd’hui, 09:15',
      text: 'Bien reçu, le questionnaire préalable a été enregistré.',
    },
  ]);
  const [draft, setDraft] = useState('');

  const menu: { id: PatientTab; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <Lock className="w-3.5 h-3.5" /> },
    { id: 'questionnaire', label: 'Questionnaire préalable', icon: <ClipboardList className="w-3.5 h-3.5" /> },
    { id: 'booking', label: 'Demande de consultation', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'history', label: 'Historique & Statuts', icon: <History className="w-3.5 h-3.5" /> },
    { id: 'guidelines', label: 'Consignes avant/après', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
    { id: 'documents', label: 'Documents & Résultats', icon: <FileLock2 className="w-3.5 h-3.5" /> },
    { id: 'messages', label: 'Messagerie privée', icon: <MessageSquare className="w-3.5 h-3.5" /> },
  ];

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setMessages((prev) => [
      ...prev,
      { sender: 'Vous (Patient)', time: 'À l’instant', text: draft.trim() },
    ]);
    setDraft('');
  };

  return (
    <div className="bg-[#F8F6F0] min-h-[700px] flex flex-col">
      {/* En-tête d'isolation strictement confidentiel */}
      <div className="bg-[#111411] text-[#F8F6F0] border-b border-[#253B2F] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CitragLogo className="w-9 h-9" />
          <div className="leading-tight">
            <span className="block font-serif text-base font-semibold">
              Espace Patient Confidentiel (18+)
            </span>
            <span className="block text-[11px] text-[#A68438]">
              Accompagnement et suivi personnel · Isolé par RLS
            </span>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#A68438]">
          <Lock className="w-3.5 h-3.5" />
          Accès : Patient + Responsable habilité uniquement
        </span>
      </div>

      <div className={`flex-1 flex ${isMobile ? 'flex-col' : 'flex-row'}`}>
        <aside className={`${isMobile ? 'border-b border-[#DFDAD0] bg-[#EFECE4]/60 p-2 flex gap-1.5 overflow-x-auto' : 'w-60 border-r border-[#DFDAD0] bg-[#EFECE4]/40 p-4 space-y-1 shrink-0'}`}>
          {menu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setNotice(null);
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

        <main className="flex-1 p-5 sm:p-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: TEMPLE_EASE }}
              className="space-y-6"
            >
              {tab === 'dashboard' && (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                        Tableau de bord confidentiel
                      </h2>
                      <p className="text-xs text-[#5C4033]">
                        Données strictement chiffrées et inaccessibles à l’administrateur technique.
                      </p>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => setTab('booking')}
                      className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                    >
                      Demander une consultation
                    </motion.button>
                  </div>

                  {/* Correction Phase 1 : rappel légal et suppression de toute promesse de santé */}
                  <div className="bg-[#EFECE4] border border-[#DFDAD0] rounded-md p-3.5 flex items-start gap-2.5 text-xs text-[#5C4033]">
                    <ShieldAlert className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                    <span>
                      Cadre éthique C.I.T.R.A.B. : les consultations relèvent d’un accompagnement traditionnel
                      validé par le temple. Elles ne remplacent jamais un avis médical et ne comportent aucune promesse de guérison.
                    </span>
                  </div>

                  <div className={`grid gap-4 items-stretch ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                    <div className={`${isMobile ? '' : 'col-span-8'} grid grid-cols-1 sm:grid-cols-2 gap-4`}>
                      <motion.div whileHover={{ y: -2 }} className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 space-y-1">
                        <p className="text-xs text-[#78655A]">Prochain rendez-vous (exemple)</p>
                        <p className="text-base font-semibold text-[#111411] tabular-nums">Statut : Confirmé</p>
                        <p className="text-xs text-[#1B4332]">Visioconférence privée · Activée à l’heure prévue</p>
                      </motion.div>
                      <motion.div whileHover={{ y: -2 }} className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 space-y-1">
                        <p className="text-xs text-[#78655A]">Questionnaire préalable</p>
                        <p className="text-base font-semibold text-[#111411]">Complété</p>
                        <p className="text-xs text-[#5C4033]">Stocké dans patient_records</p>
                      </motion.div>
                      <motion.div whileHover={{ y: -2 }} className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 space-y-1 sm:col-span-2">
                        <p className="text-xs text-[#78655A]">Circuit de suivi (9 statuts officiels)</p>
                        <p className="text-xs text-[#5C4033] leading-relaxed">
                          En attente · Accepté · Reporté · Refusé · En attente de paiement · Payé · Confirmé · Terminé · Annulé
                        </p>
                      </motion.div>
                    </div>

                    <div className={`${isMobile ? '' : 'col-span-4'} bg-[#111411] border border-[#253B2F] rounded-lg overflow-hidden flex flex-col justify-between`}>
                      <NgombiHarpPhoto className="w-full" />
                      <div className="p-3 text-[11px] text-[#F8F6F0]/80 border-t border-[#253B2F]">
                        C.I.T.R.A.B. · Espace strictement confidentiel
                      </div>
                    </div>
                  </div>
                </>
              )}

              {tab === 'questionnaire' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4 max-w-2xl">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Questionnaire préalable confidentiel
                  </h2>
                  <p className="text-xs text-[#5C4033]">
                    Collecte minimale conforme à la Loi n°025/2023 (Gabon). Accessible uniquement à vous et aux personnes expressément habilitées.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setNotice('Aperçu maquette : questionnaire enregistré dans patient_records (accès RLS strict).');
                    }}
                    className="space-y-4 text-sm"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">
                        Objet de votre demande de consultation
                      </label>
                      <textarea
                        rows={3}
                        required
                        placeholder="Décrivez sobrement votre démarche..."
                        className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]"
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-[#5C4033]">
                      <input type="checkbox" required defaultChecked className="mt-0.5 accent-[#1B4332]" />
                      <span>Je certifie être majeur(e) (18+) et comprendre que cette démarche ne remplace pas un suivi médical.</span>
                    </label>
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.98 }}
                      className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                    >
                      Enregistrer le questionnaire
                    </motion.button>
                  </form>
                  {notice && <p className="text-xs text-[#1B4332]">{notice}</p>}
                </div>
              )}

              {tab === 'booking' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-5 max-w-2xl">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Demande de consultation &amp; choix du type
                  </h2>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('in_person')}
                      className={`py-2.5 px-3 text-xs font-medium rounded-md border cursor-pointer ${
                        mode === 'in_person'
                          ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                          : 'border-[#DFDAD0] bg-[#F8F6F0] text-[#111411]'
                      }`}
                    >
                      Présentiel · Temple de Ntoum
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('remote')}
                      className={`py-2.5 px-3 text-xs font-medium rounded-md border cursor-pointer ${
                        mode === 'remote'
                          ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                          : 'border-[#DFDAD0] bg-[#F8F6F0] text-[#111411]'
                      }`}
                    >
                      Distanciel · Consultation vidéo
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Date proposée</label>
                      <input type="date" defaultValue="2026-12-22" className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Créneau horaire (WAT)</label>
                      <select className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]">
                        <option>Matin · 10:00</option>
                        <option>Après-midi · 15:00</option>
                        <option>Fin de journée · 17:30</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-xs text-[#78655A]">
                    Après examen par Papa Eli, le montant en FCFA (à valider) et le lien de paiement vérifié vous seront communiqués.
                  </p>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() =>
                      setNotice(
                        `Aperçu maquette : demande (${mode === 'remote' ? 'Distanciel' : 'Présentiel Ntoum'}) soumise en statut « En attente ».`
                      )
                    }
                    className="px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                  >
                    Soumettre la demande
                  </motion.button>
                  {notice && <p className="text-xs text-[#1B4332]">{notice}</p>}
                </div>
              )}

              {tab === 'history' && (
                <div className="space-y-4">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Historique des consultations
                  </h2>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#DFDAD0] bg-[#EFECE4]/60 text-[#5C4033]">
                          <th className="py-2.5 px-4">Date (exemple)</th>
                          <th className="py-2.5 px-4">Type</th>
                          <th className="py-2.5 px-4">Statut</th>
                          <th className="py-2.5 px-4">Paiement</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE4]">
                        <tr>
                          <td className="py-3 px-4 font-mono tabular-nums">À planifier</td>
                          <td className="py-3 px-4">Distanciel vidéo</td>
                          <td className="py-3 px-4 text-[#1B4332] font-medium">Confirmé</td>
                          <td className="py-3 px-4">Payé · Reçu émis</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === 'guidelines' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-3 max-w-2xl">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Consignes avant et après consultation
                  </h2>
                  <p className="text-xs text-[#5C4033] leading-relaxed">
                    Les recommandations pratiques transmises pour votre rendez-vous (préparation matérielle, ponctualité,
                    test de connexion en amont) s’afficheront ici uniquement après validation du texte par Papa Eli.
                  </p>
                </div>
              )}

              {tab === 'documents' && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Documents personnels et résultats communiqués
                    </h2>
                    <p className="text-xs text-[#5C4033]">
                      Stockage privé patient-confidential · Ouverture via lien signé temporaire (120 secondes).
                    </p>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg divide-y divide-[#EFECE4]">
                    <div className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#111411]">Compte rendu de consultation (exemple)</p>
                        <p className="text-xs text-[#78655A]">Déposé par le responsable habilité</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setNotice('Aperçu maquette : Edge Function get-signed-patient-file → URL signée 120s générée + journalisée.')
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-[#DFDAD0] rounded hover:bg-[#EFECE4] cursor-pointer"
                      >
                        Ouvrir (URL signée)
                      </button>
                    </div>
                  </div>
                  {notice && <p className="text-xs text-[#1B4332]">{notice}</p>}
                </div>
              )}

              {tab === 'messages' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg flex flex-col h-[450px]">
                  <div className="px-4 py-3 border-b border-[#EFECE4] flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#111411]">Messagerie privée (Canal authentifié)</span>
                    <span className="text-[#78655A]">Inaccessible à l’admin technique</span>
                  </div>
                  <div className="flex-1 p-4 space-y-3 overflow-y-auto">
                    {messages.map((m, idx) => (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`p-3 rounded-lg text-xs max-w-md space-y-1 ${
                          m.sender.startsWith('Vous')
                            ? 'ml-auto bg-[#1B4332] text-[#F8F6F0]'
                            : 'bg-[#EFECE4] text-[#111411]'
                        }`}
                      >
                        <p className="opacity-75">{m.sender} · {m.time}</p>
                        <p className="text-sm leading-relaxed">{m.text}</p>
                      </motion.div>
                    ))}
                  </div>
                  <form onSubmit={handleSendMessage} className="p-3 border-t border-[#EFECE4] flex gap-2">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Écrire un message confidentiel..."
                      className="flex-1 px-3 py-2 text-xs border border-[#DFDAD0] rounded-md bg-[#F8F6F0]"
                    />
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.97 }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Envoyer
                    </motion.button>
                  </form>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
};
