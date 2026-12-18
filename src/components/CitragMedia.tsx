import React from 'react';

interface MediaProps {
  className?: string;
}

const ACCUEIL_ASSET = '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png';
const MAQUETTE_ASSET = '/assets/aistudio/Maquette_C.I.T.R.A.G._en_six__crans_aace4f82.png';

/**
 * Affiche le logo officiel C.I.T.R.A.G. extrait sans déformation
 * directement depuis le visuel de référence fourni.
 */
export const CitragLogo: React.FC<MediaProps> = ({ className = 'w-12 h-12' }) => {
  return (
    <div
      className={`relative overflow-hidden rounded-full shrink-0 bg-[#111411] border border-[#A68438]/50 ${className}`}
      aria-label="Logo officiel MUNE NDAHU MAHANG — C.I.T.R.A.G."
    >
      <img
        src={ACCUEIL_ASSET}
        alt="Logo officiel MUNE NDAHU MAHANG — C.I.T.R.A.G."
        className="absolute max-w-none pointer-events-none select-none"
        style={{
          width: '537.6%',
          height: 'auto',
          left: '-2.15%',
          top: '-2.87%',
        }}
      />
    </div>
  );
};

/**
 * Affiche la photographie originale avec Papa Eli en conservant
 * intégralement les visages, les traits et le ratio d'aspect naturel.
 */
export const PapaEliOriginalPhoto: React.FC<MediaProps> = ({ className = '' }) => {
  return (
    <div
      className={`relative overflow-hidden aspect-[5/4] bg-[#111411] ${className}`}
    >
      <img
        src={ACCUEIL_ASSET}
        alt="Photographie officielle avec Papa Eli — visages originaux préservés"
        className="absolute max-w-none select-none"
        style={{
          width: '322.6%',
          height: 'auto',
          left: '0%',
          top: '-60.5%',
        }}
      />
    </div>
  );
};

/**
 * Affiche le portrait de Papa Eli issu de la maquette de consultation vidéo,
 * sans déformation ni retouche des traits.
 */
export const PapaEliVideoPortrait: React.FC<MediaProps> = ({ className = '' }) => {
  return (
    <div
      className={`relative overflow-hidden aspect-[4/3] bg-[#111411] ${className}`}
    >
      <img
        src={MAQUETTE_ASSET}
        alt="Papa Eli en consultation — portrait original préservé"
        className="absolute max-w-none select-none"
        style={{
          width: '408.2%',
          height: 'auto',
          left: '-155.9%',
          top: '-230.5%',
        }}
      />
    </div>
  );
};

/**
 * Affiche la harpe sacrée Ngombi issue du visuel officiel fourni,
 * sans déformation du ratio d'aspect.
 */
export const NgombiHarpPhoto: React.FC<MediaProps> = ({ className = '' }) => {
  return (
    <div
      className={`relative overflow-hidden aspect-[4/5] bg-[#111411] ${className}`}
    >
      <img
        src={ACCUEIL_ASSET}
        alt="Harpe sacrée Ngombi — visuel officiel C.I.T.R.A.G."
        className="absolute max-w-none select-none"
        style={{
          width: '714.3%',
          height: 'auto',
          left: '-610.7%',
          top: '-255.4%',
        }}
      />
    </div>
  );
};

export const OFFICIAL_ASSETS = {
  accueilRef: ACCUEIL_ASSET,
  maquetteRef: MAQUETTE_ASSET,
};
