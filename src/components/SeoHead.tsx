import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useSiteConfig } from '../contexts/SiteConfigContext';

const ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'MUNE NDAHU MAHANG — C.I.T.R.A.B. · Ntoum, Gabon',
    description:
      'Plateforme officielle de MUNE NDAHU MAHANG (Institution C.I.T.R.A.B.) à Ntoum, Zone d’Estuaire, République Gabonaise.',
  },
  '/temple': {
    title: 'Le Temple — MUNE NDAHU MAHANG (C.I.T.R.A.B.)',
    description: 'Présentation officielle du sanctuaire MUNE NDAHU MAHANG à Ntoum, Gabon.',
  },
  '/papa-eli': {
    title: 'Papa Eli — Responsable spirituel | MUNE NDAHU MAHANG',
    description: 'Autorité spirituelle et parcours officiel de Papa Eli au sein du C.I.T.R.A.B.',
  },
  '/comment-consulter': {
    title: 'Consultations & Accompagnement — MUNE NDAHU MAHANG',
    description: 'Procédure encadrée de demande de consultation en présentiel à Ntoum ou à distance.',
  },
  '/contact': {
    title: 'Contact & Localisation — MUNE NDAHU MAHANG (Ntoum, Gabon)',
    description: 'Coordonnées officielles, itinéraire vers Ntoum et formulaire d’accueil.',
  },
  '/faq': {
    title: 'Questions fréquentes — MUNE NDAHU MAHANG',
    description: 'Réponses officielles sur l’accueil, les consultations et la confidentialité.',
  },
  '/connexion': {
    title: 'Connexion — MUNE NDAHU MAHANG',
    description: 'Accédez à votre espace personnel sécurisé MUNE NDAHU MAHANG.',
  },
  '/inscription': {
    title: 'Créer un compte — MUNE NDAHU MAHANG',
    description: 'Inscription sécurisée membre ou demande d’accès patient majeur (18+).',
  },
  '/espace-membre': {
    title: 'Espace Membre — MUNE NDAHU MAHANG',
    description: 'Tableau de bord personnel membre MUNE NDAHU MAHANG (C.I.T.R.A.B.).',
  },
  '/espace-patient': {
    title: 'Espace Patient Confidentiel — MUNE NDAHU MAHANG',
    description: 'Dossier confidentiel et consultations privées MUNE NDAHU MAHANG.',
  },
  '/espace-direction-spirituelle': {
    title: 'Espace Responsable Spirituel — MUNE NDAHU MAHANG',
    description: 'Interface dédiée à Papa Eli : validations, rendez-vous et accompagnement.',
  },
  '/espace-editeur': {
    title: 'Espace Éditeur — MUNE NDAHU MAHANG',
    description: 'Rédaction et préparation éditoriale des publications MUNE NDAHU MAHANG.',
  },
  '/administration': {
    title: 'Administration & Supervision — MUNE NDAHU MAHANG',
    description: 'Console d’administration, supervision temps réel et paramètres officiels.',
  },
};

export const SeoHead: React.FC = () => {
  const location = useLocation();
  const { getSetting } = useSiteConfig();
  const { t, i18n } = useTranslation();

  useEffect(() => {
    const isFrench = i18n.language.startsWith('fr');
    const baseMeta = isFrench
      ? ROUTE_META[location.pathname] ?? {
          title: getSetting('seo_default_title', t('seo.defaultTitle')),
          description: getSetting('seo_default_description', t('seo.defaultDescription')),
        }
      : {
          title: t('seo.defaultTitle'),
          description: t('seo.defaultDescription'),
        };

    document.title = baseMeta.title;

    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', baseMeta.description);
    setMeta('meta[property="og:title"]', baseMeta.title);
    setMeta('meta[property="og:description"]', baseMeta.description);
    setMeta('meta[name="twitter:title"]', baseMeta.title);
    setMeta('meta[name="twitter:description"]', baseMeta.description);

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', `${window.location.origin}${location.pathname}`);

    let ld = document.getElementById('citrag-jsonld');
    if (!ld) {
      ld = document.createElement('script');
      ld.id = 'citrag-jsonld';
      ld.setAttribute('type', 'application/ld+json');
      document.head.appendChild(ld);
    }
    ld.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'MUNE NDAHU MAHANG',
      alternateName: 'C.I.T.R.A.B.',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Ntoum',
        addressRegion: 'Estuaire',
        addressCountry: 'GA',
      },
      url: window.location.origin,
    });
  }, [getSetting, i18n.language, location.pathname, t]);

  return null;
};
