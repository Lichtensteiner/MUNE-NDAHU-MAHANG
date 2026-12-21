import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Calendar, CreditCard, Download, FileText, Settings, User, Video } from 'lucide-react';
import { CitragLogo } from '../CitragMedia';
import { AnimatedCounter, TEMPLE_EASE } from '../MotionPrimitives';

interface MockupProps {
  isMobile: boolean;
}

type ClientTab =
  | 'overview'
  | 'profile'
  | 'events'
  | 'payments'
  | 'receipts'
  | 'notifications'
  | 'video'
  | 'settings';

export const Mockup3Client: React.FC<MockupProps> = ({ isMobile }) => {
  const [tab, setTab] = useState<ClientTab>('overview');
  const [paymentMethod, setPaymentMethod] = useState<'airtel' | 'moov' | 'card'>('airtel');
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);

  const menu: { id: ClientTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Tableau de bord', icon: <User className="w-3.5 h-3.5" /> },
    { id: 'profile', label: 'Mon profil', icon: <User className="w-3.5 h-3.5" /> },
    { id: 'events', label: 'Événements & Inscriptions', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'payments', label: 'Achats & Paiements', icon: <CreditCard className="w-3.5 h-3.5" /> },
    { id: 'receipts', label: 'Mes reçus', icon: <FileText className="w-3.5 h-3.5" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-3.5 h-3.5" /> },
    { id: 'video', label: 'Visioconférences', icon: <Video className="w-3.5 h-3.5" /> },
    { id: 'settings', label: 'Paramètres', icon: <Settings className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="bg-[#F8F6F0] min-h-[680px] flex flex-col">
      {/* En-tête C.I.T.R.A.G. */}
      <div className="bg-[#111411] text-[#F8F6F0] border-b border-[#253B2F] px-5 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <CitragLogo className="w-9 h-9" />
          <div className="leading-tight">
            <span className="block font-serif text-base font-semibold">MUNE NDAHU MAHANG · Espace Client</span>
            <span className="block text-[11px] text-[#A68438]">Institution C.I.T.R.A.B. · Ntoum</span>
          </div>
        </div>
        <span className="text-xs text-[#F8F6F0]/75 whitespace-nowrap">Compte vérifié</span>
      </div>

      <div className={`flex-1 flex ${isMobile ? 'flex-col' : 'flex-row'}`}>
        <aside className={`${isMobile ? 'border-b border-[#DFDAD0] bg-[#EFECE4]/60 p-2 flex gap-1.5 overflow-x-auto' : 'w-60 border-r border-[#DFDAD0] bg-[#EFECE4]/40 p-4 space-y-1 shrink-0'}`}>
          {menu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setPaymentNotice(null);
              }}
              className={`relative flex items-center gap-2 px-3 py-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              {tab === 'overview' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                        Tableau de bord client
                      </h2>
                      <p className="text-xs text-[#5C4033]">
                        Compteurs animés sur données fictives d’aperçu (remplacés par vos données réelles Supabase en Phase 5).
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[#78655A]">Aperçu maquette</span>
                  </div>

                  <div className={`grid gap-4 ${isMobile ? 'grid-cols-2' : 'grid-cols-4'}`}>
                    {[
                      { label: 'Mes événements (exemple)', value: 2 },
                      { label: 'Inscriptions confirmées', value: 1 },
                      { label: 'Reçus émis', value: 1 },
                      { label: 'Notifications', value: 2 },
                    ].map((stat) => (
                      <motion.div
                        key={stat.label}
                        whileHover={{ y: -2 }}
                        className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4"
                      >
                        <p className="text-xs text-[#78655A]">{stat.label}</p>
                        <p className="mt-1 text-2xl font-serif font-semibold text-[#111411]">
                          <AnimatedCounter target={stat.value} />
                        </p>
                      </motion.div>
                    ))}
                  </div>

                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-5 space-y-3">
                    <h3 className="text-lg font-serif font-semibold text-[#111411]">
                      Activités récentes (maquette)
                    </h3>
                    <div className="divide-y divide-[#EFECE4] text-sm">
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="font-medium text-[#111411]">Inscription — Événement validé par Papa Eli</p>
                          <p className="text-xs text-[#78655A]">Airtel Money · Montant FCFA à valider · Confirmé serveur</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('receipts')}
                          className="text-xs font-medium text-[#1B4332] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Télécharger le reçu
                        </button>
                      </div>
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="font-medium text-[#111411]">Règlement en attente de webhook prestataire</p>
                          <p className="text-xs text-[#78655A]">Moov Money · Aucune confirmation anticipée côté navigateur</p>
                        </div>
                        <span className="text-xs font-mono text-[#A68438]">En attente</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {tab === 'profile' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4 max-w-xl">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">Mon profil</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <label className="block text-xs text-[#78655A] mb-1">Nom complet</label>
                      <input type="text" defaultValue="Compte Client Maquette" className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                    <div>
                      <label className="block text-xs text-[#78655A] mb-1">Téléphone</label>
                      <input type="tel" placeholder="+241 ..." className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setPaymentNotice('Aperçu maquette : profil mis à jour via RLS (auth.uid() = id).')}
                    className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                  >
                    Enregistrer
                  </motion.button>
                  {paymentNotice && <p className="text-xs text-[#1B4332]">{paymentNotice}</p>}
                </div>
              )}

              {tab === 'events' && (
                <div className="space-y-4">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Événements et inscriptions
                  </h2>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg divide-y divide-[#EFECE4]">
                    <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#111411]">
                          Événements publics C.I.T.R.A.G. (programmation soumise à Papa Eli)
                        </p>
                        <p className="text-xs text-[#78655A]">
                          Dates, capacités et montants en FCFA publiés uniquement après validation officielle.
                        </p>
                      </div>
                      <span className="text-xs font-medium text-[#A68438]">En attente de validation</span>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'payments' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-5 max-w-2xl">
                  <div>
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Paiements en FCFA (XAF)
                    </h2>
                    <p className="text-xs text-[#5C4033] mt-1">
                      Montant total, acompte éventuel et solde restant calculés côté serveur. Zéro simulation.
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'airtel', label: 'Airtel Money' },
                      { id: 'moov', label: 'Moov Money' },
                      { id: 'card', label: 'Carte (Diaspora)' },
                    ].map((m) => (
                      <motion.button
                        key={m.id}
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setPaymentMethod(m.id as 'airtel' | 'moov' | 'card')}
                        className={`py-2.5 px-3 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          paymentMethod === m.id
                            ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                            : 'border-[#DFDAD0] bg-[#F8F6F0] text-[#111411]'
                        }`}
                      >
                        {m.label}
                      </motion.button>
                    ))}
                  </div>
                  <div className="p-4 bg-[#F8F6F0] border border-[#DFDAD0] rounded-md text-xs text-[#5C4033] space-y-1.5">
                    <p className="font-semibold text-[#111411]">
                      Canal choisi : {paymentMethod === 'airtel' ? 'Airtel Money Gabon' : paymentMethod === 'moov' ? 'Moov Money Gabon' : 'Carte bancaire internationale'}
                    </p>
                    <p>Tarif en FCFA : En attente de validation par Papa Eli.</p>
                    <p>Les paiements en espèces sur place à Ntoum sont enregistrés par un administrateur habilité.</p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() =>
                      setPaymentNotice(
                        'Aperçu maquette : appel à create-payment-checkout → attente de confirmation webhook officielle.'
                      )
                    }
                    className="px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                  >
                    Lancer le paiement vérifié
                  </motion.button>
                  {paymentNotice && <p className="text-xs text-[#1B4332]">{paymentNotice}</p>}
                </div>
              )}

              {tab === 'receipts' && (
                <div className="space-y-4">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">Mes reçus</h2>
                  <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#DFDAD0] bg-[#EFECE4]/60 text-[#5C4033]">
                          <th className="py-2.5 px-4">Numéro (exemple)</th>
                          <th className="py-2.5 px-4">Objet</th>
                          <th className="py-2.5 px-4">Moyen</th>
                          <th className="py-2.5 px-4 text-right">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE4]">
                        <tr>
                          <td className="py-3 px-4 font-mono tabular-nums">REC-MAQUETTE-01</td>
                          <td className="py-3 px-4">Inscription activité validée</td>
                          <td className="py-3 px-4">Airtel Money</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setPaymentNotice('Téléchargement sécurisé via bucket privé receipts-docs.')}
                              className="inline-flex items-center gap-1 text-[#1B4332] font-medium hover:underline cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Télécharger
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {paymentNotice && <p className="text-xs text-[#1B4332]">{paymentNotice}</p>}
                </div>
              )}

              {tab === 'notifications' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-3">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">Mes notifications</h2>
                  <div className="divide-y divide-[#EFECE4] text-xs">
                    <div className="py-3">
                      <p className="font-medium text-[#111411] text-sm">Confirmation serveur de paiement</p>
                      <p className="text-[#78655A] mt-0.5">Notification temps réel via canal privé Supabase Realtime.</p>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'video' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-2 text-sm text-[#5C4033]">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">Visioconférences</h2>
                  <p className="text-xs">
                    Les séances privées auxquelles votre compte est autorisé s’affichent ici avec activation à l’heure prévue.
                  </p>
                </div>
              )}

              {tab === 'settings' && (
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4 max-w-xl text-xs">
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">Paramètres &amp; APDPVP</h2>
                  <label className="flex items-center justify-between py-2 border-b border-[#EFECE4]">
                    <span>Notifications par e-mail</span>
                    <input type="checkbox" defaultChecked className="accent-[#1B4332]" />
                  </label>
                  <p className="text-[#78655A]">
                    Conformité Loi n°025/2023 : droit d’accès, de rectification et demande de suppression des données.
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
