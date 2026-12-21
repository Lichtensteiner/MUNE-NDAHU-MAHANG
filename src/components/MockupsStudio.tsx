import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Monitor, Smartphone } from 'lucide-react';
import { Mockup1Public } from './mockups/Mockup1Public';
import { Mockup2Auth } from './mockups/Mockup2Auth';
import { Mockup3Client } from './mockups/Mockup3Client';
import { Mockup4Patient } from './mockups/Mockup4Patient';
import { Mockup5Video } from './mockups/Mockup5Video';
import { Mockup6Admin } from './mockups/Mockup6Admin';
import { TEMPLE_EASE } from './MotionPrimitives';

type MockupId = 1 | 2 | 3 | 4 | 5 | 6;

const MOCKUPS_META: {
  id: MockupId;
  shortTitle: string;
  title: string;
  journey: string;
}[] = [
  {
    id: 1,
    shortTitle: '1. Site public',
    title: 'Maquette 1 · Site public MUNE NDAHU MAHANG — C.I.T.R.A.B.',
    journey:
      'Intro progressive du logo et des visuels originaux, parallaxe, Scroll Reveal, galerie immersive avec zoom, menu mobile tactile et parcours Visiteur.',
  },
  {
    id: 2,
    shortTitle: '2. Connexion & Inscription',
    title: 'Maquette 2 · Authentification Supabase Auth',
    journey:
      'Incohérence corrigée (suppression du bouton Supabase OAuth), attestation majorité 18+, consentement Loi n°025/2023 et transitions douces.',
  },
  {
    id: 3,
    shortTitle: '3. Espace client',
    title: 'Maquette 3 · Espace Client C.I.T.R.A.B.',
    journey:
      'Tableau de bord avec compteurs animés (données maquette), événements, paiements en FCFA vérifiés côté serveur et reçus PDF.',
  },
  {
    id: 4,
    shortTitle: '4. Espace patient',
    title: 'Maquette 4 · Espace Patient Confidentiel (18+)',
    journey:
      'Sous-titre éthique corrigé (aucune promesse de guérison), harpe Ngombi, dossier isolé par RLS, questionnaire, rendez-vous et messagerie privée.',
  },
  {
    id: 5,
    shortTitle: '5. Visioconférence',
    title: 'Maquette 5 · Consultation vidéo privée (Daily)',
    journey:
      'Portrait original de Papa Eli préservé, salle d’attente verrouillée jusqu’à l’heure prévue, mode audio seul bas-débit et zéro enregistrement automatique.',
  },
  {
    id: 6,
    shortTitle: '6. Administration',
    title: 'Maquette 6 · Administration & Gouvernance',
    journey:
      'Compteurs animés (données maquette), séparation stricte Administrateur Technique vs Papa Eli, validation des contenus traditionnels et audit.',
  },
];

export const MockupsStudio: React.FC = () => {
  const [activeMockup, setActiveMockup] = useState<MockupId>(1);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  const currentMeta = MOCKUPS_META.find((m) => m.id === activeMockup)!;
  const isMobile = viewport === 'mobile';

  return (
    <div className="space-y-8">
      {/* En-tête Phase 2 */}
      <section className="border-b border-[#DFDAD0] pb-8 space-y-6">
        <div>
          <p className="text-xs font-medium tracking-widest uppercase text-[#5C4033]">
            Phase 2 · Conception UX/UI &amp; Animations Framer Motion · C.I.T.R.A.B.
          </p>
          <h1 className="mt-2 text-3xl sm:text-5xl font-serif font-semibold text-[#111411] max-w-3xl leading-[1.12]">
            Six interfaces interactives ordinateur et smartphone
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#5C4033] max-w-2xl leading-relaxed">
            Intégration des visuels originaux fournis (logo C.I.T.R.A.B., photo avec Papa Eli, harpe Ngombi),
            correction des incohérences relevées en Phase 1 et prise en charge native de <code>prefers-reduced-motion</code>.
          </p>
        </div>

        {/* Sélecteur des 6 maquettes + bascule Ordinateur / Smartphone */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap gap-1 p-1 bg-[#EFECE4] rounded-lg border border-[#DFDAD0]">
            {MOCKUPS_META.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveMockup(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMockup === m.id
                    ? 'bg-[#1B4332] text-[#F8F6F0]'
                    : 'text-[#5C4033] hover:text-[#111411]'
                }`}
              >
                {m.shortTitle}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EFECE4] rounded-lg border border-[#DFDAD0] self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-[#FFFFFF] text-[#111411] shadow-2xs'
                  : 'text-[#5C4033] hover:text-[#111411]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Ordinateur</span>
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewport === 'mobile'
                  ? 'bg-[#FFFFFF] text-[#111411] shadow-2xs'
                  : 'text-[#5C4033] hover:text-[#111411]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Smartphone</span>
            </button>
          </div>
        </div>
      </section>

      {/* Parcours de la maquette sélectionnée */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg px-5 py-4">
        <div className="space-y-1">
          <h2 className="text-lg font-serif font-semibold text-[#111411]">
            {currentMeta.title}
          </h2>
          <p className="text-xs text-[#5C4033]">{currentMeta.journey}</p>
        </div>
        <span className="text-xs font-mono text-[#78655A] whitespace-nowrap">
          Format : {isMobile ? '390 px (Android / Mobile)' : '100 % (Ordinateur)'}
        </span>
      </div>

      {/* Fenêtre de prévisualisation animée */}
      <div className="flex justify-center">
        <div
          className={`transition-all duration-200 border border-[#C9C2B5] rounded-xl overflow-hidden shadow-sm bg-[#F8F6F0] ${
            isMobile ? 'w-[390px] max-w-full' : 'w-full'
          }`}
        >
          <div className="bg-[#EFECE4] border-b border-[#DFDAD0] px-4 py-2 flex items-center justify-between text-[11px] font-mono text-[#78655A]">
            <span>citrag-ntoum.ga</span>
            <span>Maquette {activeMockup} / 6</span>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeMockup}-${viewport}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25, ease: TEMPLE_EASE }}
            >
              {activeMockup === 1 && <Mockup1Public isMobile={isMobile} />}
              {activeMockup === 2 && <Mockup2Auth isMobile={isMobile} />}
              {activeMockup === 3 && <Mockup3Client isMobile={isMobile} />}
              {activeMockup === 4 && <Mockup4Patient isMobile={isMobile} />}
              {activeMockup === 5 && <Mockup5Video isMobile={isMobile} />}
              {activeMockup === 6 && <Mockup6Admin isMobile={isMobile} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
