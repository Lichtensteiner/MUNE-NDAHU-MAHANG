import React, { useState } from 'react';
import { CheckCircle2, FolderTree, GitBranch, Globe, Server } from 'lucide-react';
import { AnalysisView } from '../components/AnalysisView';
import { ArchitectureView } from '../components/ArchitectureView';
import { MockupsStudio } from '../components/MockupsStudio';
import { useAppEnvironment } from '../hooks/useAppEnvironment';

type HubTab = 'phase3' | 'phase2' | 'phase1-analysis' | 'phase1-arch';

export const ConceptionHubPage: React.FC = () => {
  const [tab, setTab] = useState<HubTab>('phase3');
  const [validatedIds, setValidatedIds] = useState<number[]>([]);
  const env = useAppEnvironment();

  const toggleValidation = (id: number) => {
    setValidatedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DFDAD0] pb-6">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#A68438]">
            Suivi d’avancement · Ludo_Consulting &amp; C.I.T.R.A.G.
          </p>
          <h1 className="mt-1 text-3xl font-serif font-semibold text-[#111411]">
            Dossier Technique (Phases 1, 2 et 3)
          </h1>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#EFECE4] rounded-lg border border-[#DFDAD0]">
          {[
            { id: 'phase3', label: 'Phase 3 · Initialisation' },
            { id: 'phase2', label: 'Phase 2 · Six maquettes' },
            { id: 'phase1-analysis', label: 'Phase 1 · Analyse' },
            { id: 'phase1-arch', label: 'Phase 1 · Architecture' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as HubTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                  : 'text-[#5C4033] hover:text-[#111411]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'phase3' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                icon: <FolderTree className="w-4 h-4 text-[#1B4332]" />,
                title: 'Structure modulaire',
                desc: 'Dossiers config, types, services, contexts, hooks, layouts, routes, pages, utils et supabase/ prêts.',
              },
              {
                icon: <Globe className="w-4 h-4 text-[#1B4332]" />,
                title: 'React Router SPA',
                desc: '13 routes publiques, Auth (/connexion, /inscription) et 4 routes privées gardées par ProtectedRoute.',
              },
              {
                icon: <GitBranch className="w-4 h-4 text-[#1B4332]" />,
                title: 'Netlify & GitHub CI',
                desc: 'netlify.toml (redirections SPA /* -> /index.html 200, en-têtes HTTP) et workflow GitHub Actions CI.',
              },
              {
                icon: <Server className="w-4 h-4 text-[#1B4332]" />,
                title: 'Connecteur Supabase',
                desc: `Environnement : ${env.appEnv} · ${env.supabaseConfigured ? 'Connecté' : 'En attente des clés VITE_SUPABASE_*'}`,
              },
            ].map((card) => (
              <div key={card.title} className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#111411]">
                  {card.icon}
                  <span>{card.title}</span>
                </div>
                <p className="text-xs text-[#5C4033] leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>

          <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-6 space-y-4">
            <h2 className="text-xl font-serif font-semibold text-[#111411]">
              Validation avant Phase 4 (Backend PostgreSQL, RLS &amp; Edge Functions)
            </h2>
            <ul className="space-y-2 text-xs text-[#5C4033]">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />
                <span>Dépendances installées : react-router-dom, @supabase/supabase-js, framer-motion, lucide-react.</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />
                <span>Aucune clé secrète (service_role, paiement, Daily) présente dans le frontend ou .env.example.</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />
                <span>Trois environnements configurés (development, staging, production) dans netlify.toml.</span>
              </li>
            </ul>
          </div>
        </div>
      )}

      {tab === 'phase2' && <MockupsStudio />}
      {tab === 'phase1-analysis' && (
        <AnalysisView validatedIds={validatedIds} onToggleValidation={toggleValidation} />
      )}
      {tab === 'phase1-arch' && <ArchitectureView />}
    </div>
  );
};
