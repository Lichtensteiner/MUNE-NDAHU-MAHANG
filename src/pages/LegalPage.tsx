import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, Scale, ShieldCheck } from 'lucide-react';

interface LegalPageProps {
  page: 'privacy' | 'terms' | 'legal';
}

export const LegalPage: React.FC<LegalPageProps> = ({ page }) => {
  const configs = {
    privacy: {
      kicker: 'Confidentialité & Loi n°025/2023 (APDPVP Gabon)',
      title: 'Politique de confidentialité — MUNE NDAHU MAHANG',
      icon: <Lock className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />,
      sections: [
        {
          heading: '1. Responsable du traitement',
          text: 'MUNE NDAHU MAHANG — Institution C.I.T.R.A.B., Zone d’Estuaire – Ntoum, République Gabonaise.',
        },
        {
          heading: '2. Séparation des espaces et protection des dossiers patients',
          text: 'Les données de compte membre sont strictement séparées des dossiers confidentiels de consultation (Espace Patient). Conformément à l’éthique de confidentialité, les administrateurs techniques ne peuvent pas consulter le contenu des dossiers personnels des patients ni leur messagerie privée.',
        },
        {
          heading: '3. Géolocalisation volontaire et consentements',
          text: 'Aucune géolocalisation en arrière-plan n’est jamais activée. Le partage de position d’un membre est strictement volontaire, limité dans le temps, visible à l’écran et révocable à tout moment.',
        },
        {
          heading: '4. Exercice de vos droits',
          text: 'Vous pouvez gérer ou retirer vos consentements à tout moment depuis votre Espace Membre → Ma fiche personnelle, ou contacter l’accueil via la page Contact.',
        },
      ],
    },
    terms: {
      kicker: 'Cadre d’utilisation de la plateforme',
      title: 'Conditions d’utilisation — MUNE NDAHU MAHANG',
      icon: <Scale className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />,
      sections: [
        {
          heading: '1. Objet de la plateforme',
          text: 'La plateforme assure l’information publique validée par Papa Eli, l’inscription des membres, la gestion des événements et l’orientation vers les consultations pour personnes majeures (18+).',
        },
        {
          heading: '2. Avertissements éthiques et médicaux',
          text: 'MUNE NDAHU MAHANG (C.I.T.R.A.B.) ne formule aucune promesse de guérison. Les accompagnements et consultations ne remplacent jamais un avis ou un suivi médical. Aucune vente ni expédition d’iboga n’est effectuée.',
        },
        {
          heading: '3. Rôles et respect des accès',
          text: 'Tout nouveau compte reçoit uniquement le rôle de base Membre. Toute tentative d’accès non autorisé à un espace protégé est bloquée par les politiques de sécurité Supabase (RLS).',
        },
      ],
    },
    legal: {
      kicker: 'Informations institutionnelles',
      title: 'Mentions légales — MUNE NDAHU MAHANG',
      icon: <ShieldCheck className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />,
      sections: [
        {
          heading: 'Éditeur du site',
          text: 'MUNE NDAHU MAHANG — Institution C.I.T.R.A.B. (Centre Initiatique Traditionnel « Bwiti »), Ntoum, Estuaire, République Gabonaise.',
        },
        {
          heading: 'Autorité spirituelle',
          text: 'Papa Eli. Tous les textes traditionnels, calendriers et tarifs publiés doivent faire l’objet d’une validation écrite préalable.',
        },
        {
          heading: 'Infrastructure & hébergement',
          text: 'Base de données, authentification et stockage chiffrés hébergés sur Supabase ; interface web déployée sur Netlify.',
        },
      ],
    },
  }[page];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 py-12 space-y-6">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 sm:p-10 space-y-6">
        <div className="space-y-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-5">
          <p className="inline-flex items-center gap-2 text-xs uppercase tracking-widest text-[#A68438]">
            {configs.icon}
            <span>{configs.kicker}</span>
          </p>
          <h1 className="text-3xl sm:text-4xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            {configs.title}
          </h1>
        </div>

        <div className="space-y-5">
          {configs.sections.map((s) => (
            <section key={s.heading} className="space-y-1.5">
              <h2 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {s.heading}
              </h2>
              <p className="text-sm text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                {s.text}
              </p>
            </section>
          ))}
        </div>

        <div className="pt-4 border-t border-[#EFECE4] dark:border-[#253B2F] flex flex-wrap gap-3 text-xs">
          <Link
            to="/contact"
            className="px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326]"
          >
            Contacter le temple
          </Link>
          <Link
            to="/"
            className="px-4 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md text-[#111411] dark:text-[#F8F6F0]"
          >
            Retour à l’accueil
          </Link>
        </div>
      </div>
    </div>
  );
};
