import React, { useMemo, useState } from 'react';
import {
  Compass,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  ShieldCheck,
} from 'lucide-react';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import {
  computeHaversineKm,
  createMapProviderAdapter,
  parseValidatedTempleCoords,
  requestBrowserPosition,
  type UserCoordinates,
} from '../services/geolocationService';

export const TempleMapSection: React.FC = () => {
  const { settings, getSetting, isFeatureEnabled } = useSiteConfig();
  const [userCoords, setUserCoords] = useState<UserCoordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [showRouteSummary, setShowRouteSummary] = useState(false);

  const adapter = useMemo(() => createMapProviderAdapter('direct_google_maps'), []);
  const templeCoords = useMemo(() => parseValidatedTempleCoords(settings), [settings]);

  if (!isFeatureEnabled('temple_geolocation')) {
    return null;
  }

  const fallbackQuery = 'Ntoum, Estuaire, Gabon';
  const directionsUrl = adapter.buildDirectionsUrl(templeCoords, userCoords, fallbackQuery);
  const placeUrl = adapter.buildPlaceUrl(templeCoords, fallbackQuery);

  const distanceKm =
    templeCoords && userCoords ? computeHaversineKm(userCoords, templeCoords) : null;

  const handleLocateMe = async () => {
    setGeoError(null);
    setLocating(true);
    try {
      const coords = await requestBrowserPosition();
      setUserCoords(coords);
      setShowRouteSummary(true);
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : 'Géolocalisation indisponible.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <section className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] uppercase tracking-widest text-[#A68438] font-medium flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            Localisation &amp; Itinéraire officiel
          </p>
          <h2 className="text-2xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Se rendre à MUNE NDAHU MAHANG (Ntoum)
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5 w-full md:w-auto">
          <button
            type="button"
            disabled={locating}
            onClick={() => void handleLocateMe()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[40px] text-xs font-medium border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] text-[#111411] dark:text-[#F8F6F0] cursor-pointer disabled:opacity-60"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438] shrink-0" />
            {locating ? 'Localisation…' : 'Me localiser'}
          </button>

          <button
            type="button"
            onClick={() => setShowRouteSummary(true)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[40px] text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer"
          >
            <Navigation className="w-3.5 h-3.5 shrink-0" />
            Obtenir l’itinéraire
          </button>

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[40px] text-xs font-medium border border-[#A68438]/60 text-[#111411] dark:text-[#F8F6F0] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#A68438] shrink-0" />
            Ouvrir dans Google Maps
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#EFECE4] dark:bg-[#111411] p-5 flex flex-col justify-between gap-4 min-h-[240px]">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332] dark:text-[#A68438]">
                <MapPin className="w-4 h-4" />
                MUNE NDAHU MAHANG — C.I.T.R.A.G.
              </span>
              <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                Zone d’Estuaire – Ntoum, République Gabonaise
              </p>
            </div>
            <a
              href={placeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-[#1B4332] dark:text-[#A68438] hover:underline shrink-0"
            >
              Voir sur Google Maps →
            </a>
          </div>

          {templeCoords ? (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg p-4 space-y-2 text-xs">
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Coordonnées officielles validées
              </p>
              <p className="font-mono text-[#1B4332] dark:text-[#A68438] tabular-nums break-words">
                Latitude : {templeCoords.latitude} · Longitude : {templeCoords.longitude}
              </p>
              {distanceKm !== null && (
                <p className="text-[#5C4033] dark:text-[#C9C2B2] tabular-nums">
                  Distance estimée à vol d’oiseau depuis votre position :{' '}
                  <strong className="text-[#111411] dark:text-[#F8F6F0]">
                    {distanceKm.toFixed(1)} km
                  </strong>
                </p>
              )}
            </div>
          ) : (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-lg p-4 space-y-1.5 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Coordonnées GPS exactes en attente de validation officielle
              </p>
              <p className="leading-relaxed">
                Par sécurité et respect de la procédure d’accueil, aucune coordonnée GPS
                approximative n’est inventée. Le lien Google Maps pointe vers la commune de{' '}
                <strong>Ntoum (Estuaire)</strong> tant que l’administration n’a pas validé les
                coordonnées exactes.
              </p>
            </div>
          )}

          <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438] shrink-0" />
            <span>
              Votre position GPS n’est jamais activée automatiquement ni enregistrée en
              arrière-plan.
            </span>
          </p>
        </div>

        <div className="lg:col-span-5 bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
          <h3 className="text-base font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Indications pratiques d’accès
          </h3>
          <p className="leading-relaxed">
            {getSetting(
              'geo_access_instructions',
              'Zone d’Estuaire – Ntoum, République Gabonaise. Les repères d’arrivée finaux sont confirmés après validation du rendez-vous.'
            )}
          </p>
          <p className="leading-relaxed">
            <strong className="text-[#111411] dark:text-[#F8F6F0]">Horaires d’accueil : </strong>
            {getSetting(
              'contact_hours',
              'Sur rendez-vous confirmé uniquement (Afrique/Libreville UTC+1).'
            )}
          </p>

          {userCoords && (
            <div className="p-3 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#1B4332]/35 rounded-md space-y-1">
              <p className="font-semibold text-[#1B4332] dark:text-[#A68438]">
                Votre position détectée (session locale uniquement)
              </p>
              <p className="font-mono tabular-nums text-[11px]">
                {userCoords.latitude}, {userCoords.longitude}
                {userCoords.accuracyMeters ? ` (±${userCoords.accuracyMeters} m)` : ''}
              </p>
            </div>
          )}

          {showRouteSummary && (
            <div className="pt-2 border-t border-[#DFDAD0] dark:border-[#2C3F33] space-y-2">
              <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                Itinéraire prêt via Google Maps
              </p>
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-[#1B4332] dark:text-[#A68438] hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Lancer la navigation vers MUNE NDAHU MAHANG
              </a>
            </div>
          )}

          {geoError && (
            <p className="p-2.5 rounded-md bg-[#EFECE4] dark:bg-[#1E261E] border border-[#8B261D]/40 text-[#8B261D] dark:text-[#F2B8B5]">
              {geoError}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
