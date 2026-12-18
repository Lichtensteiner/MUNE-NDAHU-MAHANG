import React, { useState } from 'react';
import { Check, Filter, ShieldAlert } from 'lucide-react';
import { ANALYSIS_POINTS, PAPA_ELI_VALIDATION_LIST } from '../data/analysisData';

interface AnalysisViewProps {
  validatedIds: number[];
  onToggleValidation: (id: number) => void;
}

export const AnalysisView: React.FC<AnalysisViewProps> = ({
  validatedIds,
  onToggleValidation,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('Toutes');

  const categories = [
    'Toutes',
    'Contradiction',
    'Sécurité & Éthique',
    'Performance Gabon',
    'Amélioration technique',
  ];

  const filteredPoints =
    categoryFilter === 'Toutes'
      ? ANALYSIS_POINTS
      : ANALYSIS_POINTS.filter((p) => p.category === categoryFilter);

  return (
    <div className="space-y-16">
      {/* En-tête éditorial */}
      <section className="border-b border-[#DFDAD0] pb-10">
        <p className="text-xs font-medium tracking-widest uppercase text-[#5C4033]">
          Phase A · Audit du cahier des charges v2.1 · 17 décembre 2026
        </p>
        <h1 className="mt-3 text-3xl sm:text-5xl font-serif font-semibold text-[#111411] max-w-3xl leading-[1.12]">
          Analyse critique, arbitrages techniques et points à valider avec Papa Eli
        </h1>
        <p className="mt-4 text-base text-[#5C4033] max-w-2xl leading-relaxed">
          Revue complète des exigences fonctionnelles, juridiques (APDPVP Gabon, cadre réglementaire iboga),
          opérationnelles (réseau mobile Ntoum) et architecturales avant tout développement complet.
        </p>

        {/* Bandeau métrique sobre sans cartes imbriquées */}
        <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-6 pt-6 border-t border-[#DFDAD0]">
          <div>
            <p className="text-xs text-[#78655A]">Points d'architecture arbitrés</p>
            <p className="mt-1 text-2xl font-serif font-semibold text-[#111411] tabular-nums">
              {ANALYSIS_POINTS.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#78655A]">Tables PostgreSQL modélisées</p>
            <p className="mt-1 text-2xl font-serif font-semibold text-[#111411] tabular-nums">
              22
            </p>
          </div>
          <div>
            <p className="text-xs text-[#78655A]">Ensembles de maquettes</p>
            <p className="mt-1 text-2xl font-serif font-semibold text-[#111411] tabular-nums">
              6
            </p>
          </div>
          <div>
            <p className="text-xs text-[#78655A]">Éléments validés avec Papa Eli</p>
            <p className="mt-1 text-2xl font-serif font-semibold text-[#1B4332] tabular-nums">
              {validatedIds.length} / {PAPA_ELI_VALIDATION_LIST.length}
            </p>
          </div>
        </div>
      </section>

      {/* Section 01 : Contradictions & Améliorations */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411]">
              01. Contradictions relevées et améliorations proposées
            </h2>
            <p className="mt-1 text-sm text-[#5C4033]">
              Chaque arbitrage garantit la confidentialité des dossiers patients, la fiabilité des paiements et la fluidité au Gabon.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFECE4] rounded-lg border border-[#DFDAD0]">
            <span className="px-2 text-xs text-[#78655A] flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5" />
              Filtre
            </span>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-[#FFFFFF] text-[#111411] shadow-xs'
                    : 'text-[#5C4033] hover:text-[#111411]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredPoints.map((point, index) => (
            <article
              key={point.id}
              className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-[#78655A]">
                  <span className="font-mono tabular-nums text-[#A68438] font-medium">
                    0{index + 1}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#1B4332]">{point.category}</span>
                </div>
                <h3 className="text-xl font-serif font-semibold text-[#111411]">
                  {point.title}
                </h3>
                <div className="space-y-2 text-sm leading-relaxed">
                  <p className="text-[#5C4033]">
                    <span className="font-semibold text-[#111411]">Constat : </span>
                    {point.observation}
                  </p>
                  <p className="text-[#5C4033]">
                    <span className="font-semibold text-[#1B4332]">Architecture retenue : </span>
                    {point.resolution}
                  </p>
                </div>
              </div>
              <div className="pt-3 border-t border-[#EFECE4] text-xs text-[#5C4033]">
                <span className="font-semibold text-[#111411]">Bénéfice : </span>
                {point.impact}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Section 02 : Règles éthiques & réglementaires non négociables */}
      <section className="bg-[#EFECE4] border border-[#DFDAD0] rounded-lg p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#A68438] shrink-0 mt-0.5" />
          <div className="space-y-4">
            <h2 className="text-2xl font-serif font-semibold text-[#111411]">
              02. Cadre éthique, traditionnel et juridique (Gabon / APDPVP)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-[#5C4033] leading-relaxed">
              <div>
                <h3 className="font-sans font-semibold text-[#111411] mb-1">
                  Respect strict de la tradition
                </h3>
                <p>
                  Aucun secret initiatique ni représentation rituelle inventée. Les bains de médecine et
                  d'attirance restent absents du site public ; les bains de chance ne figurent qu'après
                  validation écrite de Papa Eli.
                </p>
              </div>
              <div>
                <h3 className="font-sans font-semibold text-[#111411] mb-1">
                  Protection des consultants
                </h3>
                <p>
                  Aucune promesse de guérison. Mention systématique indiquant que les consultations
                  spirituelles ne remplacent pas un avis médical. Comptes patients réservés aux majeurs (18+).
                </p>
              </div>
              <div>
                <h3 className="font-sans font-semibold text-[#111411] mb-1">
                  Réglementation Iboga & APDPVP
                </h3>
                <p>
                  Aucune vente ni expédition d'iboga ou de dérivés sur le site. Déclaration préalable des
                  traitements de données sensibles auprès de l'APDPVP au Gabon avant mise en production.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 03 : Les 16 éléments à valider avec Papa Eli */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411]">
              03. Informations à valider avec Papa Eli (Section 20)
            </h2>
            <p className="mt-1 text-sm text-[#5C4033]">
              Aucune donnée du temple ni aucun tarif n'est inventé dans les maquettes. Cochez les points validés lors de vos échanges.
            </p>
          </div>
          <p className="text-xs font-mono tabular-nums text-[#1B4332] font-medium">
            Progression : {validatedIds.length} / {PAPA_ELI_VALIDATION_LIST.length} validés
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DFDAD0] bg-[#EFECE4]/60 text-xs font-semibold text-[#5C4033]">
                  <th className="py-3 px-4 w-12">N°</th>
                  <th className="py-3 px-4">Élément à valider</th>
                  <th className="py-3 px-4">Module concerné</th>
                  <th className="py-3 px-4">Précision attendue</th>
                  <th className="py-3 px-4 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] text-sm">
                {PAPA_ELI_VALIDATION_LIST.map((item) => {
                  const isDone = validatedIds.includes(item.id);
                  return (
                    <tr
                      key={item.id}
                      onClick={() => onToggleValidation(item.id)}
                      className="hover:bg-[#F8F6F0] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#78655A]">
                        {String(item.id).padStart(2, '0')}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111411]">
                        {item.title}
                      </td>
                      <td className="py-3 px-4 text-[#5C4033] whitespace-nowrap">
                        {item.section}
                      </td>
                      <td className="py-3 px-4 text-[#5C4033] max-w-md">
                        {item.detail}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleValidation(item.id);
                          }}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded border transition-colors cursor-pointer ${
                            isDone
                              ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                              : 'bg-[#F8F6F0] text-[#5C4033] border-[#DFDAD0] hover:border-[#1B4332]'
                          }`}
                        >
                          {isDone && <Check className="w-3.5 h-3.5" />}
                          {isDone ? 'Validé' : item.status}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
