import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-8 py-16">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-8 space-y-5 text-center">
        <p className="text-xs uppercase tracking-widest text-[#A68438] font-medium">
          MUNE NDAHU MAHANG · Erreur 404
        </p>
        <h1 className="text-3xl sm:text-4xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
          Page introuvable
        </h1>
        <p className="text-sm text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
          L’adresse demandée n’existe pas ou a été déplacée. Vous pouvez revenir à l’accueil
          officiel de MUNE NDAHU MAHANG (C.I.T.R.A.G.) ou consulter nos rubriques publiques.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            to="/"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326]"
          >
            <Home className="w-3.5 h-3.5" />
            Accueil officiel
          </Link>
          <Link
            to="/contact"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E]"
          >
            <Compass className="w-3.5 h-3.5 text-[#A68438]" />
            Contact &amp; localisation
          </Link>
        </div>
      </div>
    </div>
  );
};
