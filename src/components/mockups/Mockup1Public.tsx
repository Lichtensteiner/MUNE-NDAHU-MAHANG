import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  Compass,
  Expand,
  Mail,
  MapPin,
  Menu,
  Phone,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  CitragLogo,
  NgombiHarpPhoto,
  OFFICIAL_ASSETS,
  PapaEliOriginalPhoto,
} from '../CitragMedia';
import { ParallaxFrame, ScrollReveal, TEMPLE_EASE } from '../MotionPrimitives';

interface MockupProps {
  isMobile: boolean;
}

type PublicSection =
  | 'accueil'
  | 'temple'
  | 'tradition'
  | 'activites'
  | 'galerie'
  | 'consultations'
  | 'actualites'
  | 'contact';

interface GalleryItem {
  id: string;
  title: string;
  subtitle: string;
  type: 'photo-papa' | 'ngombi' | 'banner-ref' | 'sanctuary' | 'courtyard' | 'canopy';
  src?: string;
}

export const Mockup1Public: React.FC<MockupProps> = ({ isMobile }) => {
  const [section, setSection] = useState<PublicSection>('accueil');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [introKey, setIntroKey] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contactSent, setContactSent] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<GalleryItem | null>(null);

  const navItems: { id: PublicSection; label: string }[] = [
    { id: 'accueil', label: 'Accueil' },
    { id: 'temple', label: 'Le Temple' },
    { id: 'tradition', label: 'Tradition' },
    { id: 'activites', label: 'Activités' },
    { id: 'consultations', label: 'Comment consulter ?' },
  ];

  const allSections: { id: PublicSection; label: string }[] = [
    { id: 'accueil', label: 'Accueil' },
    { id: 'temple', label: 'Le Temple & Papa Eli' },
    { id: 'tradition', label: 'Histoire, lignée & enseignements' },
    { id: 'activites', label: 'Activités & événements' },
    { id: 'galerie', label: 'Galerie multimédia' },
    { id: 'consultations', label: 'Comment consulter ? & Étranger' },
    { id: 'actualites', label: 'Actualités' },
    { id: 'contact', label: 'FAQ & Contact' },
  ];

  const galleryItems: GalleryItem[] = [
    {
      id: 'g-1',
      title: 'Photographie officielle avec Papa Eli',
      subtitle: 'Visages originaux préservés sans modification · Référence C.I.T.R.A.B.',
      type: 'photo-papa',
      src: OFFICIAL_ASSETS.accueilRef,
    },
    {
      id: 'g-2',
      title: 'Harpe sacrée Ngombi',
      subtitle: 'Visuel officiel C.I.T.R.A.B. · Proportions originales respectées',
      type: 'ngombi',
      src: OFFICIAL_ASSETS.accueilRef,
    },
    {
      id: 'g-3',
      title: 'Sanctuaire naturel (visuel d’ambiance Ntoum)',
      subtitle: 'En attente des photographies définitives du temple',
      type: 'sanctuary',
      src: '/src/assets/images/ntoum_sanctuary_pavilion_1797515991533.jpg',
    },
    {
      id: 'g-4',
      title: 'Cour ombragée et botanique (Estuaire)',
      subtitle: 'Architecture bois et pierre · Ambiance maquette',
      type: 'courtyard',
      src: '/src/assets/images/estuaire_courtyard_nature_1797515992935.jpg',
    },
    {
      id: 'g-5',
      title: 'Forêt équatoriale à l’aube (Ntoum)',
      subtitle: 'Province de l’Estuaire, Gabon',
      type: 'canopy',
      src: '/src/assets/images/gabon_forest_canopy_1797515993307.jpg',
    },
    {
      id: 'g-6',
      title: 'Planche officielle de référence C.I.T.R.A.B.',
      subtitle: 'Identité complète · MUNE NDAHU MAHANG (C.I.T.R.A.B.)',
      type: 'banner-ref',
      src: OFFICIAL_ASSETS.accueilRef,
    },
  ];

  const faqItems = [
    {
      q: 'Comment demander une consultation auprès de MUNE NDAHU MAHANG ?',
      a: 'Les demandes se font depuis l’espace patient sécurisé (réservé aux personnes majeures 18+) après lecture des conditions et remplissage du questionnaire préalable.',
    },
    {
      q: 'Les consultations remplacent-elles un suivi médical ?',
      a: 'Non. Le C.I.T.R.A.B. ne formule aucune promesse de guérison et ses consultations ne remplacent jamais un avis ou un traitement médical.',
    },
    {
      q: 'La plateforme propose-t-elle de l’iboga ou des dérivés ?',
      a: 'Non. Aucune vente ni expédition d’iboga ou de dérivés n’est effectuée sur la plateforme, conformément à l’éthique du temple et au droit gabonais.',
    },
  ];

  const navigateTo = (target: PublicSection) => {
    setSection(target);
    setMobileMenuOpen(false);
  };

  return (
    <div className="bg-[#F8F6F0] text-[#111411] min-h-[720px] flex flex-col relative">
      {/* En-tête officiel C.I.T.R.A.B. */}
      <header className="border-b border-[#253B2F] bg-[#111411] text-[#F8F6F0] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 relative z-20">
        <button
          type="button"
          onClick={() => navigateTo('accueil')}
          className="flex items-center gap-3 text-left shrink-0 cursor-pointer group"
        >
          <CitragLogo className="w-10 h-10 transition-transform duration-200 group-hover:scale-105" />
          <div className="leading-tight">
            <span className="block font-serif text-base sm:text-lg font-semibold tracking-tight text-[#F8F6F0] whitespace-nowrap">
              MUNE NDAHU MAHANG · C.I.T.R.A.B.
            </span>
            <span className="block text-[11px] text-[#A68438] whitespace-nowrap">
              Unité - Partager et tradition · Ntoum, Gabon
            </span>
          </div>
        </button>

        {!isMobile ? (
          <nav className="flex items-center gap-5 text-xs font-medium text-[#F8F6F0]/80">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer py-1 ${
                  section === item.id
                    ? 'text-[#A68438] border-b border-[#A68438]'
                    : 'hover:text-[#F8F6F0]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        ) : (
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="w-11 h-11 flex items-center justify-center rounded-md border border-[#2C3F33] bg-[#1B4332]/40 text-[#F8F6F0] cursor-pointer active:scale-95 transition-transform"
            aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        )}

        {!isMobile && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => navigateTo('consultations')}
            className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/40 rounded-md hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Comment consulter ?
          </motion.button>
        )}
      </header>

      {/* Menu mobile animé tactile (Smartphone) */}
      <AnimatePresence>
        {isMobile && mobileMenuOpen && (
          <motion.nav
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.28, ease: TEMPLE_EASE }}
            className="overflow-hidden bg-[#161B16] border-b border-[#2A3A2E] text-[#F8F6F0] z-20"
          >
            <div className="p-4 space-y-1.5">
              {allSections.map((item, idx) => (
                <motion.button
                  key={item.id}
                  type="button"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.03, duration: 0.2 }}
                  onClick={() => navigateTo(item.id)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 text-left text-xs font-medium rounded-md flex items-center justify-between transition-colors cursor-pointer ${
                    section === item.id
                      ? 'bg-[#1B4332] text-[#F8F6F0]'
                      : 'text-[#F8F6F0]/80 hover:bg-[#1F2920]'
                  }`}
                >
                  <span>{item.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#A68438]" />
                </motion.button>
              ))}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>

      {/* Sous-barre de navigation complète sur ordinateur */}
      {!isMobile && (
        <div className="border-b border-[#DFDAD0] bg-[#EFECE4]/70 px-6 py-2 flex items-center justify-between gap-4 overflow-x-auto text-xs text-[#5C4033]">
          <div className="flex items-center gap-2">
            {allSections.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigateTo(tab.id)}
                className={`px-2.5 py-1 rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  section === tab.id
                    ? 'bg-[#FFFFFF] text-[#111411] font-medium shadow-2xs'
                    : 'hover:text-[#111411]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {section === 'accueil' && (
            <button
              type="button"
              onClick={() => setIntroKey((k) => k + 1)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B4332] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Rejouer l’intro
            </button>
          )}
        </div>
      )}

      {/* Contenu avec transition fluide AnimatePresence */}
      <main className="flex-1 p-5 sm:p-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: TEMPLE_EASE }}
            className="space-y-12"
          >
            {section === 'accueil' && (
              <>
                {/* 1. Animation d'introduction progressive sur la page d'accueil */}
                <section
                  key={introKey}
                  className="bg-[#111411] text-[#F8F6F0] rounded-xl border border-[#2A3A2E] overflow-hidden"
                >
                  <div className={`grid items-stretch ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                    <motion.div
                      initial="hidden"
                      animate="visible"
                      variants={{
                        hidden: {},
                        visible: { transition: { staggerChildren: 0.11 } },
                      }}
                      className={`${isMobile ? '' : 'col-span-7'} p-6 sm:p-10 flex flex-col justify-between gap-6`}
                    >
                      <div className="space-y-4">
                        <motion.div
                          variants={{
                            hidden: { opacity: 0, scale: 0.9 },
                            visible: { opacity: 1, scale: 1, transition: { duration: 0.5, ease: TEMPLE_EASE } },
                          }}
                          className="flex items-center gap-3.5"
                        >
                          <CitragLogo className="w-16 h-16" />
                          <div className="text-xs space-y-0.5">
                            <p className="uppercase tracking-widest text-[#A68438]">
                              Centre Initiatique Traditionnel « Bwiti »
                            </p>
                            <p className="text-[#F8F6F0]/80">
                              Zone d’Estuaire – Ntoum, République Gabonaise
                            </p>
                          </div>
                        </motion.div>

                        <motion.h1
                          variants={{
                            hidden: { opacity: 0, y: 14 },
                            visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: TEMPLE_EASE } },
                          }}
                          className="text-3xl sm:text-5xl font-serif font-semibold leading-[1.12] text-[#F8F6F0]"
                        >
                          MUNE NDAHU MAHANG — C.I.T.R.A.B.
                        </motion.h1>

                        <motion.p
                          variants={{
                            hidden: { opacity: 0, y: 12 },
                            visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: TEMPLE_EASE } },
                          }}
                          className="font-serif italic text-lg text-[#A68438]"
                        >
                          « Une voie spirituelle, un chemin d’harmonie au cœur du Gabon » · Unité - Partager et tradition
                        </motion.p>

                        <motion.p
                          variants={{
                            hidden: { opacity: 0, y: 10 },
                            visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: TEMPLE_EASE } },
                          }}
                          className="text-sm text-[#F8F6F0]/80 max-w-xl leading-relaxed"
                        >
                          Sous l’autorité spirituelle de Papa Eli. Présentation institutionnelle, accueil des visiteurs,
                          demandes de consultation en présentiel ou à distance et suivi confidentiel sécurisé.
                        </motion.p>
                      </div>

                      <motion.div
                        variants={{
                          hidden: { opacity: 0, y: 10 },
                          visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: TEMPLE_EASE } },
                        }}
                        className="flex flex-wrap items-center gap-3 pt-2"
                      >
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => navigateTo('temple')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/40 rounded-md hover:bg-[#143326] transition-colors cursor-pointer"
                        >
                          Découvrir le temple
                          <ArrowRight className="w-3.5 h-3.5" />
                        </motion.button>
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => navigateTo('consultations')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium border border-[#F8F6F0]/25 text-[#F8F6F0] rounded-md hover:bg-[#F8F6F0]/10 transition-colors cursor-pointer"
                        >
                          <Compass className="w-3.5 h-3.5 text-[#A68438]" />
                          Comment consulter ?
                        </motion.button>
                      </motion.div>
                    </motion.div>

                    {/* Photographie originale avec Papa Eli (visages intacts, sans déformation) */}
                    <div className={`${isMobile ? '' : 'col-span-5'} border-t lg:border-t-0 lg:border-l border-[#2A3A2E] flex flex-col justify-between bg-[#161B16]`}>
                      <PapaEliOriginalPhoto className="w-full" />
                      <div className="p-4 text-xs text-[#F8F6F0]/75 border-t border-[#2A3A2E]">
                        Photographie officielle avec Papa Eli (visages originaux préservés sans retouche).
                      </div>
                    </div>
                  </div>
                </section>

                {/* Bandeau d'accès rapides corrigé (icône Compass à la place du stéthoscope) */}
                <ScrollReveal>
                  <div className={`grid gap-3 ${isMobile ? 'grid-cols-2' : 'grid-cols-4'}`}>
                    {[
                      { label: 'Le Temple & Papa Eli', target: 'temple' as PublicSection },
                      { label: 'Activités & Événements', target: 'activites' as PublicSection },
                      { label: 'Galerie Ngombi & Ntoum', target: 'galerie' as PublicSection },
                      { label: 'Comment consulter ?', target: 'consultations' as PublicSection },
                    ].map((card) => (
                      <motion.button
                        key={card.label}
                        type="button"
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => navigateTo(card.target)}
                        className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 text-left hover:border-[#1B4332] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-xs font-medium text-[#111411]">{card.label}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#1B4332] shrink-0" />
                      </motion.button>
                    ))}
                  </div>
                </ScrollReveal>

                {/* Section Mission + Parallaxe subtile + Harpe sacrée Ngombi */}
                <ScrollReveal>
                  <div className={`grid gap-6 items-stretch ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                    <div className={`${isMobile ? '' : 'col-span-5'} rounded-lg overflow-hidden border border-[#DFDAD0] bg-[#FFFFFF] flex flex-col`}>
                      <ParallaxFrame className="h-52">
                        <img
                          src="/src/assets/images/ntoum_sanctuary_pavilion_1797515991533.jpg"
                          alt="Sanctuaire naturel en bois de Ntoum"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </ParallaxFrame>
                      <div className="p-5 space-y-2 flex-1 flex flex-col justify-between">
                        <div>
                          <p className="text-xs text-[#78655A]">Accueil institutionnel · Ntoum</p>
                          <h2 className="mt-1 text-2xl font-serif font-semibold text-[#111411]">
                            Mission et cadre d’accueil
                          </h2>
                          <p className="mt-2 text-xs text-[#5C4033] leading-relaxed">
                            Présenter le temple, faciliter les inscriptions aux activités ouvertes et encadrer les
                            consultations dans le respect strict de la tradition et des personnes.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateTo('tradition')}
                          className="text-xs font-medium text-[#1B4332] hover:underline self-start pt-2 cursor-pointer"
                        >
                          Consulter les textes validés →
                        </button>
                      </div>
                    </div>

                    <div className={`${isMobile ? '' : 'col-span-4'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-5 flex flex-col justify-between space-y-4`}>
                      <div className="space-y-3">
                        <p className="text-xs text-[#A68438] font-medium">
                          Éléments en attente de validation par Papa Eli
                        </p>
                        <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                          Activités et services
                        </h2>
                        <ul className="space-y-2.5 text-xs text-[#5C4033]">
                          <li className="pb-2 border-b border-[#EFECE4]">
                            <span className="font-medium text-[#111411]">Prochain événement :</span>{' '}
                            Intitulé, date et capacité en attente de confirmation officielle.
                          </li>
                          <li className="pb-2 border-b border-[#EFECE4]">
                            <span className="font-medium text-[#111411]">Consultations :</span>{' '}
                            Présentiel à Ntoum ou distanciel vidéo (tarifs FCFA à valider).
                          </li>
                          <li>
                            <span className="font-medium text-[#111411]">Bains de chance / Initiations :</span>{' '}
                            Publication conditionnée à la validation écrite du responsable.
                          </li>
                        </ul>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateTo('activites')}
                        className="text-xs font-medium text-[#1B4332] hover:underline self-start cursor-pointer"
                      >
                        Voir le calendrier des activités →
                      </button>
                    </div>

                    <div className={`${isMobile ? '' : 'col-span-3'} bg-[#111411] text-[#F8F6F0] border border-[#2A3A2E] rounded-lg overflow-hidden flex flex-col justify-between`}>
                      <NgombiHarpPhoto className="w-full" />
                      <div className="p-4 text-xs border-t border-[#2A3A2E]">
                        <p className="font-medium text-[#A68438]">Harpe sacrée Ngombi</p>
                        <p className="text-[#F8F6F0]/70 mt-0.5">Visuel original préservé</p>
                      </div>
                    </div>
                  </div>
                </ScrollReveal>
              </>
            )}

            {section === 'temple' && (
              <ScrollReveal>
                <div className={`grid gap-8 items-start ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                  <div className={`${isMobile ? '' : 'col-span-7'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 sm:p-8 space-y-5`}>
                    <p className="text-xs uppercase tracking-widest text-[#A68438]">
                      MUNE NDAHU MAHANG · Institution C.I.T.R.A.B.
                    </p>
                    <h2 className="text-3xl font-serif font-semibold text-[#111411]">
                      Présentation du temple et de Papa Eli
                    </h2>
                    <p className="text-sm text-[#5C4033] leading-relaxed">
                      Conformément à vos consignes, la biographie officielle de Papa Eli, l’historique complet du
                      sanctuaire de Ntoum et les statuts juridiques ne sont pas inventés : ces emplacements sont prêts
                      à recevoir les textes définitifs validés par le responsable spirituel.
                    </p>
                    <div className="p-4 bg-[#EFECE4] rounded-md text-xs text-[#5C4033] space-y-1.5">
                      <p className="font-semibold text-[#111411]">Contenus en attente de remise par Papa Eli :</p>
                      <p>· Biographie autorisée de Papa Eli · Parcours et responsabilités au sein du C.I.T.R.A.B.</p>
                      <p>· Statut juridique enregistré au Gabon · Règles d’accueil à Ntoum.</p>
                    </div>
                  </div>
                  <div className={`${isMobile ? '' : 'col-span-5'} space-y-3`}>
                    <div className="rounded-lg overflow-hidden border border-[#DFDAD0]">
                      <PapaEliOriginalPhoto className="w-full" />
                    </div>
                    <p className="text-xs font-serif italic text-[#78655A]">
                      Photographie officielle avec Papa Eli — intégrée sans altération des visages.
                    </p>
                  </div>
                </div>
              </ScrollReveal>
            )}

            {section === 'tradition' && (
              <ScrollReveal>
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 sm:p-8 space-y-6">
                  <div>
                    <p className="text-xs uppercase tracking-widest text-[#A68438]">
                      Validation obligatoire avant publication
                    </p>
                    <h2 className="mt-2 text-3xl font-serif font-semibold text-[#111411]">
                      Histoire, lignée et enseignements publics
                    </h2>
                  </div>
                  <p className="text-sm text-[#5C4033] max-w-2xl leading-relaxed">
                    Aucun texte spirituel ni secret initiatique n’est rédigé artificiellement dans cette maquette.
                    Le module d’administration (Maquette 6) intègre un statut <code>pending_validation</code> empêchant
                    toute mise en ligne tant que Papa Eli n’a pas apposé sa validation.
                  </p>
                  <div className={`grid gap-4 ${isMobile ? 'grid-cols-1' : 'grid-cols-3'}`}>
                    <div className="p-4 border border-[#DFDAD0] rounded-md space-y-1">
                      <p className="text-xs font-semibold text-[#1B4332]">Secrets initiatiques</p>
                      <p className="text-xs text-[#5C4033]">Strictement exclus de toute publication publique.</p>
                    </div>
                    <div className="p-4 border border-[#DFDAD0] rounded-md space-y-1">
                      <p className="text-xs font-semibold text-[#1B4332]">Pratiques non validées</p>
                      <p className="text-xs text-[#5C4033]">Bains de médecine et d’attirance jamais publiés.</p>
                    </div>
                    <div className="p-4 border border-[#DFDAD0] rounded-md space-y-1">
                      <p className="text-xs font-semibold text-[#1B4332]">Harpe sacrée Ngombi</p>
                      <p className="text-xs text-[#5C4033]">Seul le visuel officiel fourni est présenté, sans texte inventé.</p>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            )}

            {section === 'activites' && (
              <ScrollReveal>
                <div className="space-y-6">
                  <div>
                    <h2 className="text-3xl font-serif font-semibold text-[#111411]">
                      Activités et événements publics
                    </h2>
                    <p className="text-xs text-[#5C4033] mt-1">
                      Calendrier et tarifs FCFA affichés uniquement après validation par Papa Eli.
                    </p>
                  </div>
                  <div className={`grid gap-5 ${isMobile ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {[
                      {
                        title: 'Événements communautaires et accueil',
                        meta: 'Statut : En attente de validation du calendrier par Papa Eli',
                        desc: 'Les inscriptions se feront depuis l’Espace Client avec gestion automatique de capacité.',
                      },
                      {
                        title: 'Activités traditionnelles ouvertes',
                        meta: 'Publication conditionnelle · Validation requise',
                        desc: 'Aucune cérémonie ni tarif n’est publié sans validation écrite préalable du responsable spirituel.',
                      },
                    ].map((act) => (
                      <motion.div
                        key={act.title}
                        whileHover={{ y: -2 }}
                        className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-3"
                      >
                        <p className="text-xs text-[#A68438] font-medium">{act.meta}</p>
                        <h3 className="text-xl font-serif font-semibold text-[#111411]">{act.title}</h3>
                        <p className="text-sm text-[#5C4033]">{act.desc}</p>
                        <button
                          type="button"
                          onClick={() => navigateTo('consultations')}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:underline cursor-pointer"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          Consulter les modalités
                        </button>
                      </motion.div>
                    ))}
                  </div>
                </div>
              </ScrollReveal>
            )}

            {/* 7. Galerie photo immersive avec zoom léger et Lightbox */}
            {section === 'galerie' && (
              <ScrollReveal>
                <div className="space-y-6">
                  <div>
                    <h2 className="text-3xl font-serif font-semibold text-[#111411]">
                      Galerie photos et vidéos officielle
                    </h2>
                    <p className="text-xs text-[#5C4033] mt-1">
                      Cliquez sur un visuel pour l’ouvrir en plein format avec zoom léger et transitions douces.
                    </p>
                  </div>
                  <div className={`grid gap-5 ${isMobile ? 'grid-cols-1' : 'grid-cols-3'}`}>
                    {galleryItems.map((item) => (
                      <motion.button
                        key={item.id}
                        type="button"
                        whileHover={{ y: -3 }}
                        whileTap={{ scale: 0.99 }}
                        onClick={() => setLightboxItem(item)}
                        className="group text-left bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden cursor-pointer flex flex-col"
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#111411]">
                          <div className="w-full h-full transition-transform duration-300 ease-out group-hover:scale-[1.04]">
                            {item.type === 'photo-papa' && <PapaEliOriginalPhoto className="w-full h-full" />}
                            {item.type === 'ngombi' && <NgombiHarpPhoto className="w-full h-full" />}
                            {item.type === 'banner-ref' && (
                              <img
                                src={item.src}
                                alt={item.title}
                                className="w-full h-full object-contain bg-[#111411]"
                              />
                            )}
                            {(item.type === 'sanctuary' || item.type === 'courtyard' || item.type === 'canopy') && (
                              <img
                                src={item.src}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            )}
                          </div>
                          <span className="absolute bottom-2 right-2 p-1.5 rounded bg-[#111411]/75 text-[#F8F6F0] opacity-0 group-hover:opacity-100 transition-opacity">
                            <Expand className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <div className="p-3.5 space-y-1">
                          <p className="text-sm font-medium text-[#111411]">{item.title}</p>
                          <p className="text-xs text-[#78655A]">{item.subtitle}</p>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </div>
              </ScrollReveal>
            )}

            {section === 'consultations' && (
              <ScrollReveal>
                <div className={`grid gap-6 ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                  <div className={`${isMobile ? '' : 'col-span-7'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 sm:p-8 space-y-5`}>
                    <h2 className="text-3xl font-serif font-semibold text-[#111411]">
                      Comment consulter ? (Présentiel ou à distance)
                    </h2>
                    <p className="text-sm text-[#5C4033] leading-relaxed">
                      Parcours encadré en 11 étapes : création du compte patient (18+), questionnaire préalable,
                      proposition de date, examen par Papa Eli, règlement vérifié côté serveur en FCFA, puis
                      confirmation du rendez-vous à Ntoum ou ouverture de la salle vidéo privée.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="p-4 bg-[#F8F6F0] border border-[#DFDAD0] rounded-md space-y-1">
                        <p className="font-semibold text-[#111411]">Présentiel · Ntoum</p>
                        <p className="text-[#5C4033]">Tarif FCFA à valider · Mobile Money, CB ou espèces enregistrées.</p>
                      </div>
                      <div className="p-4 bg-[#F8F6F0] border border-[#DFDAD0] rounded-md space-y-1">
                        <p className="font-semibold text-[#111411]">Visioconférence privée</p>
                        <p className="text-[#5C4033]">Tarif FCFA à valider · Adaptée à la diaspora et aux connexions mobiles.</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#5C4033] pt-1">
                      <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0" />
                      <span>Aucune promesse de guérison · Les consultations ne remplacent pas un avis médical.</span>
                    </div>
                  </div>

                  <div className={`${isMobile ? '' : 'col-span-5'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4`}>
                    <h3 className="text-xl font-serif font-semibold text-[#111411]">
                      Visiteurs venant de l’étranger &amp; Ntoum
                    </h3>
                    <div className="space-y-3 text-xs text-[#5C4033] leading-relaxed">
                      <p className="flex items-start gap-2">
                        <MapPin className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
                        <span>Zone d’Estuaire – Ntoum, Gabon (itinéraire communiqué après confirmation du rendez-vous).</span>
                      </p>
                      <p className="flex items-start gap-2">
                        <Phone className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
                        <span>Contacts et relais à l’étranger : numéros officiels en attente de validation écrite par Papa Eli.</span>
                      </p>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            )}

            {section === 'actualites' && (
              <ScrollReveal>
                <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 sm:p-8 space-y-5">
                  <h2 className="text-3xl font-serif font-semibold text-[#111411]">
                    Actualités officielles du C.I.T.R.A.B.
                  </h2>
                  <div className="divide-y divide-[#EFECE4] text-sm">
                    <div className="py-4">
                      <p className="text-xs text-[#A68438]">Publication institutionnelle · Phase de conception</p>
                      <p className="mt-1 font-serif text-lg font-semibold text-[#111411]">
                        Déploiement prochain de la plateforme numérique MUNE NDAHU MAHANG (C.I.T.R.A.B.)
                      </p>
                    </div>
                    <div className="py-4">
                      <p className="text-xs text-[#78655A]">En attente de validation par Papa Eli</p>
                      <p className="mt-1 font-serif text-lg font-semibold text-[#111411]">
                        Annonces communautaires et calendrier officiel
                      </p>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            )}

            {section === 'contact' && (
              <ScrollReveal>
                <div className={`grid gap-6 ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                  <div className={`${isMobile ? '' : 'col-span-6'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4`}>
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">FAQ</h2>
                    <div className="divide-y divide-[#EFECE4]">
                      {faqItems.map((item, idx) => (
                        <div key={item.q} className="py-3">
                          <button
                            type="button"
                            onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                            className="w-full flex items-center justify-between text-left text-sm font-medium text-[#111411] cursor-pointer"
                          >
                            <span>{item.q}</span>
                            <ChevronDown
                              className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                                openFaq === idx ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          <AnimatePresence>
                            {openFaq === idx && (
                              <motion.p
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={{ duration: 0.22 }}
                                className="overflow-hidden mt-2 text-xs text-[#5C4033] leading-relaxed"
                              >
                                {item.a}
                              </motion.p>
                            )}
                          </AnimatePresence>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className={`${isMobile ? '' : 'col-span-6'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4`}>
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Contacter le temple
                    </h2>
                    <AnimatePresence mode="wait">
                      {contactSent ? (
                        <motion.div
                          key="sent"
                          initial={{ opacity: 0, scale: 0.98 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0 }}
                          className="p-4 bg-[#EFECE4] rounded-md text-xs text-[#1B4332] space-y-2"
                        >
                          <p className="font-semibold">
                            Aperçu maquette : demande enregistrée dans contact_requests.
                          </p>
                          <button
                            type="button"
                            onClick={() => setContactSent(false)}
                            className="underline cursor-pointer"
                          >
                            Envoyer un autre message
                          </button>
                        </motion.div>
                      ) : (
                        <motion.form
                          key="form"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          onSubmit={(e) => {
                            e.preventDefault();
                            setContactSent(true);
                          }}
                          className="space-y-3 text-xs"
                        >
                          <div>
                            <label className="block font-medium text-[#5C4033] mb-1">Nom complet</label>
                            <input
                              type="text"
                              required
                              placeholder="Votre nom"
                              className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] focus:outline-none focus:border-[#1B4332]"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#5C4033] mb-1">Adresse e-mail</label>
                            <input
                              type="email"
                              required
                              placeholder="nom@exemple.ga"
                              className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] focus:outline-none focus:border-[#1B4332]"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#5C4033] mb-1">Message</label>
                            <textarea
                              rows={3}
                              required
                              placeholder="Votre demande d'information..."
                              className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] focus:outline-none focus:border-[#1B4332]"
                            />
                          </div>
                          <motion.button
                            type="submit"
                            whileTap={{ scale: 0.98 }}
                            className="inline-flex items-center gap-2 px-4 py-2.5 font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Envoyer la demande
                          </motion.button>
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </ScrollReveal>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Modale Lightbox de la galerie */}
      <AnimatePresence>
        {lightboxItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxItem(null)}
            className="fixed inset-0 z-50 bg-[#111411]/85 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25, ease: TEMPLE_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#161B16] border border-[#2C3F33] rounded-xl max-w-3xl w-full overflow-hidden text-[#F8F6F0]"
            >
              <div className="px-4 py-3 border-b border-[#2C3F33] flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-serif font-semibold">{lightboxItem.title}</p>
                  <p className="text-xs text-[#F8F6F0]/70">{lightboxItem.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  className="p-2 rounded-md hover:bg-[#1B4332]/40 cursor-pointer"
                  aria-label="Fermer l’aperçu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 flex justify-center bg-[#111411]">
                {lightboxItem.type === 'photo-papa' && <PapaEliOriginalPhoto className="w-full max-w-md rounded" />}
                {lightboxItem.type === 'ngombi' && <NgombiHarpPhoto className="w-full max-w-xs rounded" />}
                {(lightboxItem.type === 'banner-ref' ||
                  lightboxItem.type === 'sanctuary' ||
                  lightboxItem.type === 'courtyard' ||
                  lightboxItem.type === 'canopy') && (
                  <img
                    src={lightboxItem.src}
                    alt={lightboxItem.title}
                    referrerPolicy="no-referrer"
                    className="max-h-[70vh] w-auto object-contain rounded"
                  />
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pied de page sobre */}
      <footer className="border-t border-[#253B2F] bg-[#111411] text-[#F8F6F0]/75 px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span>MUNE NDAHU MAHANG · C.I.T.R.A.B. · Ntoum, Estuaire, Gabon</span>
        <span>Aucune promesse de guérison · Pas de vente d’iboga · Loi n°025/2023 (APDPVP)</span>
      </footer>
    </div>
  );
};
