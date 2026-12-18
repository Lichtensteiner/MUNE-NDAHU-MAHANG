import React from 'react';
import { ArrowUp, Globe, Lock, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CitragLogo } from './CitragMedia';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { sanitizeExternalHttpsUrl } from '../utils/validation';

export const DynamicFooter: React.FC = () => {
  const { getSetting, isFeatureEnabled } = useSiteConfig();

  if (!isFeatureEnabled('dynamic_footer')) {
    return null;
  }

  const officialName = getSetting('official_name', 'MUNE NDAHU MAHANG');
  const institutionName = getSetting('institution_name', 'C.I.T.R.A.G.');
  const presentation = getSetting(
    'footer_presentation',
    'Centre Initiatique Traditionnel « Bwiti » sous l’autorité spirituelle de Papa Eli. Accueil sobre, confidentialité et respect de la tradition.'
  );
  const slogan = getSetting('temple_slogan', '« Unité - Partager et tradition »');
  const locationText = getSetting(
    'temple_location',
    'Zone d’Estuaire – Ntoum, République Gabonaise.'
  );
  const contactPhone = getSetting('contact_phone', '');
  const contactEmail = getSetting('contact_email', '');
  const legalNotice = getSetting(
    'footer_legal_notice',
    'Aucune promesse de guérison · Les consultations ne remplacent pas un avis médical · Aucune vente ni expédition d’iboga · Conformité Loi n°025/2023 (APDPVP Gabon).'
  );
  const copyrightText = getSetting(
    'footer_copyright',
    '© 2026 MUNE NDAHU MAHANG — Institution C.I.T.R.A.G. Tous droits réservés.'
  );
  const showScrollTop = getSetting('footer_show_scroll_top', 'true') !== 'false';

  const socialLinks = [
    { label: 'Facebook', url: sanitizeExternalHttpsUrl(getSetting('social_facebook_url', '')) },
    { label: 'YouTube', url: sanitizeExternalHttpsUrl(getSetting('social_youtube_url', '')) },
    { label: 'Instagram', url: sanitizeExternalHttpsUrl(getSetting('social_instagram_url', '')) },
    { label: 'WhatsApp', url: sanitizeExternalHttpsUrl(getSetting('social_whatsapp_url', '')) },
  ].filter((s): s is { label: string; url: string } => Boolean(s.url));

  const scrollToTop = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  return (
    <footer className="border-t border-[#253B2F] bg-[#111411] text-[#F8F6F0]/85">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-8 text-xs">
        {/* Zone 1 : Identité institutionnelle */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-start gap-3">
            <CitragLogo className="w-11 h-11 shrink-0" />
            <div className="space-y-1">
              <p className="font-serif text-base font-semibold text-[#F8F6F0]">
                {officialName}
              </p>
              <p className="text-[11px] uppercase tracking-widest text-[#A68438]">
                Institution : {institutionName}
              </p>
            </div>
          </div>
          <p className="text-[#F8F6F0]/75 leading-relaxed">{presentation}</p>
          <p className="text-[#A68438] italic font-serif">{slogan}</p>
        </div>

        {/* Zone 2 : Navigation rapide */}
        <div className="space-y-2.5">
          <p className="font-semibold text-[#F8F6F0]">Navigation rapide</p>
          <ul className="space-y-1.5 text-[#F8F6F0]/75">
            <li><Link to="/temple" className="hover:text-[#A68438]">Le Temple</Link></li>
            <li><Link to="/papa-eli" className="hover:text-[#A68438]">Papa Eli</Link></li>
            <li><Link to="/activites" className="hover:text-[#A68438]">Nos Activités</Link></li>
            <li><Link to="/galerie" className="hover:text-[#A68438]">Médiathèque</Link></li>
            <li><Link to="/evenements" className="hover:text-[#A68438]">Événements</Link></li>
            <li><Link to="/faq" className="hover:text-[#A68438]">Questions fréquentes</Link></li>
          </ul>
        </div>

        {/* Zone 3 : Espaces utilisateurs */}
        <div className="space-y-2.5">
          <p className="font-semibold text-[#F8F6F0]">Espaces utilisateurs</p>
          <ul className="space-y-1.5 text-[#F8F6F0]/75">
            <li><Link to="/connexion" className="hover:text-[#A68438]">Connexion</Link></li>
            <li><Link to="/inscription" className="hover:text-[#A68438]">Créer un compte</Link></li>
            <li><Link to="/espace-client" className="hover:text-[#A68438]">Espace Membre</Link></li>
            <li><Link to="/espace-patient" className="hover:text-[#A68438]">Espace Patient (18+)</Link></li>
            <li><Link to="/espace-responsable" className="hover:text-[#A68438]">Espace Responsable</Link></li>
            <li><Link to="/espace-editeur" className="hover:text-[#A68438]">Espace Éditeur</Link></li>
            <li><Link to="/administration" className="hover:text-[#A68438]">Administration</Link></li>
          </ul>
        </div>

        {/* Zone 4 : Contact et localisation */}
        <div className="space-y-2.5">
          <p className="font-semibold text-[#F8F6F0]">Contact &amp; Localisation</p>
          <div className="space-y-2 text-[#F8F6F0]/75">
            <p className="flex items-start gap-2">
              <MapPin className="w-3.5 h-3.5 text-[#A68438] shrink-0 mt-0.5" />
              <span>{locationText}</span>
            </p>
            {contactPhone ? (
              <p className="flex items-center gap-2 tabular-nums">
                <Phone className="w-3.5 h-3.5 text-[#A68438] shrink-0" />
                <span>{contactPhone}</span>
              </p>
            ) : (
              <p className="text-[11px] text-[#F8F6F0]/55">
                Téléphone officiel en attente de validation écrite.
              </p>
            )}
            {contactEmail && (
              <p className="flex items-center gap-2 break-all">
                <Mail className="w-3.5 h-3.5 text-[#A68438] shrink-0" />
                <span>{contactEmail}</span>
              </p>
            )}
            <Link
              to="/contact"
              className="inline-block text-[#A68438] hover:underline font-medium pt-0.5"
            >
              Itinéraire &amp; Contact →
            </Link>
          </div>
        </div>

        {/* Zone 5 & 6 : Informations légales / confidentialité + Réseaux sociaux */}
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="font-semibold text-[#F8F6F0] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
              Informations légales
            </p>
            <ul className="space-y-1 text-[#F8F6F0]/75">
              <li>
                <Link to="/politique-confidentialite" className="hover:text-[#A68438] inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Politique de confidentialité
                </Link>
              </li>
              <li>
                <Link to="/conditions-utilisation" className="hover:text-[#A68438]">
                  Conditions d’utilisation
                </Link>
              </li>
              <li>
                <Link to="/mentions-legales" className="hover:text-[#A68438]">
                  Mentions légales
                </Link>
              </li>
            </ul>
            <p className="text-[11px] text-[#F8F6F0]/60 leading-relaxed pt-1">{legalNotice}</p>
          </div>

          <div className="space-y-1.5">
            <p className="font-semibold text-[#F8F6F0] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#A68438]" />
              Réseaux sociaux
            </p>
            {socialLinks.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {socialLinks.map((item) => (
                  <a
                    key={item.label}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded border border-[#2C3F33] text-[#F8F6F0]/80 hover:border-[#A68438] hover:text-[#A68438] transition-colors"
                  >
                    {item.label}
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[#F8F6F0]/55">
                Canaux officiels en attente de publication depuis l’administration.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-[#253B2F] bg-[#0B0E0B] safe-bottom">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left text-[11px] text-[#F8F6F0]/65">
          <span>{copyrightText}</span>
          {showScrollTop && (
            <button
              type="button"
              onClick={scrollToTop}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md border border-[#2C3F33] text-[#F8F6F0]/85 hover:border-[#A68438] hover:text-[#A68438] transition-colors cursor-pointer shrink-0"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              Haut de page
            </button>
          )}
        </div>

        {/* Zone discrète de signature du développeur */}
        <div className="border-t border-[#253B2F]/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3 flex flex-col items-center text-center gap-1.5 text-[11px] text-[#F8F6F0]/60">
            <p className="text-[#F8F6F0]/75">
              Site conçu et développé par{' '}
              <a
                href="https://3000-imzgjec075l2qdfkr32uc.e2b.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#A68438] hover:text-[#C4A152] underline decoration-[#A68438]/40 underline-offset-2 hover:decoration-[#C4A152] transition-colors"
              >
                Ludo_Consulting
              </a>
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-[10px] text-[#F8F6F0]/60">
              <span className="font-semibold tracking-wide text-[#A68438]/90">
                Ludo_Consulting
              </span>
              <span className="hidden sm:inline text-[#2C3F33]" aria-hidden="true">
                ·
              </span>
              <span className="font-serif italic text-[11px] text-[#F8F6F0]/70">
                « Innover – Développer – Réussir »
              </span>
              <span className="hidden sm:inline text-[#2C3F33]" aria-hidden="true">
                ·
              </span>
              <span className="font-serif italic text-[11px] text-[#F8F6F0]/65">
                « Inspiration céleste, l’exigence professionnelle. »
              </span>
            </div>
            <p className="max-w-3xl text-[10px] leading-relaxed text-[#F8F6F0]/45">
              La conception graphique, le développement et l&apos;intégration technique de cette
              plateforme sont réalisés par Ludo_Consulting, sous réserve des droits respectifs de
              leurs auteurs et titulaires.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
};
