import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Layers,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  Video,
} from 'lucide-react';
import { fetchConsultationCategories } from '../../services/patientWorkflowService';
import type { ConsultationCategory } from '../../types/domain';

interface ConsultationInfoPanelProps {
  section: 'presentation' | 'faq';
  onStartRequest: (categoryId?: string) => void;
}

const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: 'Y a-t-il un paiement en ligne sur la plateforme ?',
    a: 'Non. Aucun paiement en ligne (ni Airtel Money, ni Moov Money, ni carte bancaire) n’est effectué sur la plateforme. Les demandes sont traitées administrativement. Si une consultation nécessite une contribution financière, les modalités sont communiquées directement par le Nima en dehors de la plateforme.',
  },
  {
    q: 'Quels modes de consultation à distance sont disponibles ?',
    a: 'Selon votre demande et la catégorie choisie, vous pouvez demander une Visioconférence privée intégrée, un Appel audio intégré (idéal si votre connexion Internet est faible) ou un échange via WhatsApp.',
  },
  {
    q: 'Mes informations et observations restent-elles confidentielles ?',
    a: 'Oui. Vos demandes, échanges privés et comptes rendus sont protégés par des règles de sécurité strictes (RLS). Seuls vous et le Nima (ou un accompagnant autorisé avec votre consentement) pouvez accéder à votre suivi. Les observations privées du Nima ne sont jamais visibles par vous ni par l’administrateur technique.',
  },
  {
    q: 'Comment fonctionne la prise de rendez-vous ?',
    a: 'Après l’envoi de votre demande, le Nima l’examine, peut demander des précisions, puis vous propose un créneau horaire (fuseau Africa/Libreville). Vous pouvez confirmer ce créneau ou demander un autre horaire.',
  },
  {
    q: 'Vais-je recevoir des rappels avant ma consultation ?',
    a: 'Oui. Dès que votre rendez-vous est confirmé, des rappels automatiques sont programmés 24 heures, 1 heure et 15 minutes avant la séance (sans jamais contenir de détail confidentiel).',
  },
  {
    q: 'Puis-je basculer de la vidéo vers l’audio pendant la consultation ?',
    a: 'Oui. Dans la salle de consultation intégrée, le bouton « Passer en audio seul » coupe immédiatement la caméra afin de préserver la stabilité de l’échange audio sur les réseaux mobiles.',
  },
];

export const ConsultationInfoPanel: React.FC<ConsultationInfoPanelProps> = ({
  section,
  onStartRequest,
}) => {
  const [categories, setCategories] = useState<ConsultationCategory[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    void fetchConsultationCategories().then((res) => setCategories(res.items));
  }, []);

  if (section === 'faq') {
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#A68438]" />
            Questions fréquentes
          </h2>
          <p className="text-[#5C4033] dark:text-[#C9C2B2] mt-1">
            Tout savoir sur le déroulement, la confidentialité et les modalités de vos consultations
            spirituelles.
          </p>

          <div className="mt-5 divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-3">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-3 text-left font-semibold text-[#111411] dark:text-[#F8F6F0] cursor-pointer"
                  >
                    <span>{item.q}</span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#A68438] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#78655A] shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <p className="mt-2 text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Présentation du Nima */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-xl p-5 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p className="text-[11px] font-medium uppercase tracking-widest text-[#A68438]">
              MUNE NDAHU MAHANG · C.I.T.R.A.B. (Ntoum, Gabon)
            </p>
            <h2 className="text-2xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
              Présentation du Nima &amp; cadre de consultation
            </h2>
            <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
              Les consultations spirituelles sont conduites par le Nima dans la continuité des
              traditions du sanctuaire MUNE NDAHU MAHANG, avec écoute, discernement et respect
              absolu de votre vie privée.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onStartRequest()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] rounded-lg font-medium cursor-pointer shrink-0"
          >
            Faire une demande
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#EFECE4] dark:border-[#253B2F]">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#1B4332] dark:text-[#86C8A5] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">Strictement confidentiel</p>
              <p className="text-[#78655A] dark:text-[#C9C2B2]">
                Aucun enregistrement audio ni vidéo. Données isolées par RLS.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Video className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">Gestion administrative</p>
              <p className="text-[#78655A] dark:text-[#C9C2B2]">
                Aucun paiement en ligne. Modalités vues directement avec le Nima si besoin.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <MessageCircle className="w-4 h-4 text-[#1B4332] dark:text-[#86C8A5] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">3 modes à distance</p>
              <p className="text-[#78655A] dark:text-[#C9C2B2]">
                Visioconférence, appel audio ou WhatsApp selon vos possibilités.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Types de consultations (administrables) */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#A68438]" />
            Types de consultations proposés
          </h3>
          <p className="text-[#78655A] dark:text-[#C9C2B2] mt-0.5">
            Sélectionnez une catégorie pour initier directement votre demande.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="p-4 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/70 dark:bg-[#111411] flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <p className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  {cat.label}
                </p>
                <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                  {cat.description || 'Accompagnement personnalisé selon votre démarche.'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[#78655A]">
                  <span className="tabular-nums">{cat.default_duration_minutes} min env.</span>
                  {cat.supports_video && (
                    <span className="inline-flex items-center gap-1">
                      <Video className="w-3 h-3 text-[#1B4332] dark:text-[#86C8A5]" />
                      Vidéo
                    </span>
                  )}
                  {cat.supports_audio && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3 text-[#1B4332] dark:text-[#86C8A5]" />
                      Audio
                    </span>
                  )}
                  {cat.supports_whatsapp && (
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="w-3 h-3 text-[#A68438]" />
                      WhatsApp
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onStartRequest(cat.id)}
                className="w-full py-2 rounded-lg border border-[#1B4332]/45 text-[#1B4332] dark:text-[#86C8A5] hover:bg-[#1B4332] hover:text-[#F8F6F0] font-medium transition-colors cursor-pointer"
              >
                Demander cette consultation
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
