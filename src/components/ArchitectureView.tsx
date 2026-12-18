import React, { useState } from 'react';
import { Database, Lock, Server, ShieldCheck } from 'lucide-react';
import { DB_TABLES, EDGE_FUNCTIONS, RLS_MATRIX } from '../data/architectureData';

export const ArchitectureView: React.FC = () => {
  const [selectedDomain, setSelectedDomain] = useState<string>('Tous');

  const domains = [
    'Tous',
    'Comptes & permissions',
    'Consultations & patients',
    'Paiements',
    'Visioconférences',
    'Communication & événements',
  ];

  const visibleTables =
    selectedDomain === 'Tous'
      ? DB_TABLES
      : DB_TABLES.filter((t) => t.domain === selectedDomain);

  return (
    <div className="space-y-16">
      {/* En-tête */}
      <section className="border-b border-[#DFDAD0] pb-10">
        <p className="text-xs font-medium tracking-widest uppercase text-[#5C4033]">
          Phase A · Architecture Technique Définitive · Zéro Firebase
        </p>
        <h1 className="mt-3 text-3xl sm:text-5xl font-serif font-semibold text-[#111411] max-w-3xl leading-[1.12]">
          Infrastructure Netlify &amp; Supabase orientée sécurité et faible bande passante
        </h1>
        <p className="mt-4 text-base text-[#5C4033] max-w-2xl leading-relaxed">
          Frontend React + TypeScript déployé sur Netlify (CDN global et routage SPA) connecté à un backend
          Supabase exclusif : PostgreSQL avec Row Level Security (RLS), Auth, Storage chiffré, Edge Functions et Realtime privé.
        </p>
      </section>

      {/* Schéma d'architecture système */}
      <section className="space-y-5">
        <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411]">
          01. Schéma global des flux et cloisonnement des secrets
        </h2>
        <div className="bg-[#111411] text-[#F8F6F0] rounded-lg p-6 overflow-x-auto border border-[#2C322C]">
          <pre className="font-mono text-xs sm:text-sm leading-relaxed whitespace-pre">
{`┌─────────────────────────────────────────────────────────────────────────────┐
│  FRONTEND — NETLIFY (HTTPS · CDN · Redirections SPA /* -> /index.html 200)  │
│  React 19 + TypeScript + Tailwind CSS + React Router                        │
│  Variables exposées uniquement : VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY  │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                │ HTTPS / WSS (JWT utilisateur)
                                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  BACKEND — SUPABASE (Projet Dev -> Préproduction -> Production)             │
│                                                                             │
│  ┌─────────────────────┐   ┌─────────────────────────────────────────────┐  │
│  │ Supabase Auth       │   │ PostgreSQL + Row Level Security (22 tables) │  │
│  │ · Inscription 18+   │──▶│ · Isolation stricte patient_records         │  │
│  │ · Vérif. e-mail     │   │ · Blocage admin_tech sur dossiers patients  │  │
│  │ · Sessions JWT      │   │ · Journal access_audit_logs (append-only)   │  │
│  └─────────────────────┘   └──────────────────────┬──────────────────────┘  │
│                                                   │                         │
│  ┌─────────────────────┐   ┌──────────────────────▼──────────────────────┐  │
│  │ Supabase Storage    │   │ Edge Functions (Deno · Secrets serveur)     │  │
│  │ · public-media      │   │ · create-payment-intent & payment-webhook   │  │
│  │ · admin-docs (privé)│◀──│ · record-cash-payment (espèces Ntoum)       │  │
│  │ · patient-confid.   │   │ · issue-video-token (Daily / Jitsi)         │  │
│  │   (URLs signées 2m) │   │ · sign-patient-document & assign-role       │  │
│  └─────────────────────┘   └──────────┬───────────────────────┬──────────┘  │
│                                       │                       │             │
│  ┌─────────────────────┐              │                       │             │
│  │ Realtime (Canaux    │              ▼                       ▼             │
│  │ privés authentifiés)│   ┌──────────────────┐   ┌──────────────────────┐  │
│  └─────────────────────┘   │ Agrégateur Gab.  │   │ Daily / Jitsi Video  │  │
│                            │ Airtel · Moov ·  │   │ · Jetons temporaires │  │
│                            │ Carte · Webhooks │   │ · Sans enregistrement│  │
│                            └──────────────────┘   └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘`}
          </pre>
        </div>
      </section>

      {/* Modèle de données PostgreSQL (22 tables) */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411]">
              02. Modèle relationnel PostgreSQL (22 tables)
            </h2>
            <p className="mt-1 text-sm text-[#5C4033]">
              Migrations SQL versionnées sur GitHub. RLS activé sur l'ensemble des tables privées et sensibles.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 p-1 bg-[#EFECE4] rounded-lg border border-[#DFDAD0]">
            {domains.map((domain) => (
              <button
                key={domain}
                type="button"
                onClick={() => setSelectedDomain(domain)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedDomain === domain
                    ? 'bg-[#FFFFFF] text-[#111411] shadow-xs'
                    : 'text-[#5C4033] hover:text-[#111411]'
                }`}
              >
                {domain}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DFDAD0] bg-[#EFECE4]/60 text-xs font-semibold text-[#5C4033]">
                  <th className="py-3 px-4">Table</th>
                  <th className="py-3 px-4">Domaine</th>
                  <th className="py-3 px-4">Rôle &amp; Colonnes clés</th>
                  <th className="py-3 px-4">Politique RLS</th>
                  <th className="py-3 px-4">Sensibilité</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] text-sm">
                {visibleTables.map((table) => (
                  <tr key={table.name} className="hover:bg-[#F8F6F0] transition-colors align-top">
                    <td className="py-3.5 px-4 font-mono text-xs font-medium text-[#1B4332] whitespace-nowrap">
                      {table.name}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#78655A] whitespace-nowrap">
                      {table.domain}
                    </td>
                    <td className="py-3.5 px-4 space-y-1.5 max-w-md">
                      <p className="text-[#111411] leading-snug">{table.purpose}</p>
                      <p className="font-mono text-[11px] text-[#78655A]">
                        {table.keyColumns.join(' · ')}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5C4033] max-w-sm leading-relaxed">
                      {table.rlsPolicy}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap font-medium text-[#111411]">
                      {table.sensitivity}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Matrice RLS */}
      <section className="space-y-5">
        <div className="flex items-center gap-2">
          <Lock className="w-5 h-5 text-[#1B4332]" />
          <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411]">
            03. Matrice des droits et Row Level Security (RLS)
          </h2>
        </div>
        <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DFDAD0] bg-[#EFECE4]/60 text-xs font-semibold text-[#5C4033]">
                  <th className="py-3 px-4">Ressource protégée</th>
                  <th className="py-3 px-4">Visiteur</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Admin Technique</th>
                  <th className="py-3 px-4">Papa Eli / Habilité</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] text-xs">
                {RLS_MATRIX.map((row) => (
                  <tr key={row.resource} className="hover:bg-[#F8F6F0]">
                    <td className="py-3.5 px-4 font-medium text-[#111411]">{row.resource}</td>
                    <td className="py-3.5 px-4 text-[#5C4033]">{row.visiteur}</td>
                    <td className="py-3.5 px-4 text-[#5C4033]">{row.client}</td>
                    <td className="py-3.5 px-4 text-[#5C4033]">{row.patient}</td>
                    <td className={`py-3.5 px-4 ${row.adminTech.includes('INTERDIT') ? 'font-semibold text-[#8B261D]' : 'text-[#5C4033]'}`}>
                      {row.adminTech}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#1B4332]">{row.papaEli}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Edge Functions & Storage / Netlify */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-[#1B4332]" />
            <h2 className="text-2xl font-serif font-semibold text-[#111411]">
              04. Supabase Edge Functions
            </h2>
          </div>
          <div className="space-y-3">
            {EDGE_FUNCTIONS.map((fn) => (
              <div key={fn.name} className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#1B4332]">{fn.name}</span>
                  <span className="text-xs text-[#78655A]">{fn.trigger}</span>
                </div>
                <p className="text-sm text-[#5C4033] leading-relaxed">{fn.responsibility}</p>
                <p className="font-mono text-[11px] text-[#78655A]">
                  Secrets serveur : {fn.secretsUsed.join(' · ')}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Database className="w-5 h-5 text-[#1B4332]" />
              <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                05. Buckets Storage &amp; Confidentialité
              </h2>
            </div>
            <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg divide-y divide-[#EFECE4]">
              <div className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#111411]">public-media</span>
                  <span className="text-[#1B4332] font-medium">Public (lecture seule validée)</span>
                </div>
                <p className="text-sm text-[#5C4033]">
                  Photographies et vidéos autorisées par Papa Eli, illustrations des actualités et événements.
                </p>
              </div>
              <div className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#111411]">admin-docs</span>
                  <span className="text-[#5C4033] font-medium">Privé (Admin &amp; Reçus)</span>
                </div>
                <p className="text-sm text-[#5C4033]">
                  Reçus PDF numérotés et pièces administratives accessibles uniquement au titulaire et aux finances.
                </p>
              </div>
              <div className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#111411]">patient-confidential</span>
                  <span className="text-[#8B261D] font-medium">Privé strict · URLs signées 120s</span>
                </div>
                <p className="text-sm text-[#5C4033]">
                  Documents patients et résultats de consultation. Aucun accès direct ; signature temporaire via Edge Function après audit.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#1B4332]" />
              <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                06. Configuration Netlify &amp; Environnements
              </h2>
            </div>
            <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-lg p-5 space-y-3 text-sm text-[#5C4033]">
              <p>
                <span className="font-semibold text-[#111411]">Trois environnements isolés : </span>
                Développement local (données fictives), Préproduction Netlify (tests RLS, sandbox Mobile Money, tests Daily/Jitsi), Production (domaine officiel HTTPS).
              </p>
              <div className="bg-[#111411] text-[#F8F6F0] rounded p-3 font-mono text-xs overflow-x-auto">
{`# netlify.toml
[build]
  command = "npm run build"
  publish = "dist"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200`}
              </div>
              <p className="text-xs text-[#78655A]">
                Variables Netlify frontend autorisées : VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY uniquement. Toutes les clés secrètes restent dans les Secrets Supabase Edge Functions.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
