import { supabase } from './supabaseClient';
import type { LocationShare } from '../types/domain';

export type MapProviderMode = 'direct_google_maps' | 'google_maps_platform';

export interface ValidatedTempleCoordinates {
  latitude: number;
  longitude: number;
  validated: boolean;
}

export interface UserCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
}

export interface MapProviderAdapter {
  mode: MapProviderMode;
  buildPlaceUrl: (coords: ValidatedTempleCoordinates | null, fallbackQuery: string) => string;
  buildDirectionsUrl: (
    destination: ValidatedTempleCoordinates | null,
    origin: UserCoordinates | null,
    fallbackQuery: string
  ) => string;
}

export function parseValidatedTempleCoords(
  settings: Record<string, string>
): ValidatedTempleCoordinates | null {
  const isValidated = settings.geo_validated === 'true';
  const rawLat = (settings.geo_latitude ?? '').trim();
  const rawLng = (settings.geo_longitude ?? '').trim();
  if (!isValidated || !rawLat || !rawLng) return null;

  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return { latitude: lat, longitude: lng, validated: true };
}

export function computeHaversineKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number }
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function createMapProviderAdapter(
  mode: MapProviderMode = 'direct_google_maps'
): MapProviderAdapter {
  return {
    mode,
    buildPlaceUrl(coords, fallbackQuery) {
      if (coords) {
        return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${coords.latitude},${coords.longitude}`
        )}`;
      }
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        fallbackQuery
      )}`;
    },
    buildDirectionsUrl(destination, origin, fallbackQuery) {
      const destParam = destination
        ? `${destination.latitude},${destination.longitude}`
        : fallbackQuery;
      const base = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
        destParam
      )}`;
      if (origin) {
        return `${base}&origin=${encodeURIComponent(
          `${origin.latitude},${origin.longitude}`
        )}`;
      }
      return base;
    },
  };
}

export function requestBrowserPosition(): Promise<UserCoordinates> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new Error(
          'La géolocalisation n’est pas disponible sur ce navigateur ou cet appareil.'
        )
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Autorisation de géolocalisation refusée. Vous pouvez toujours utiliser l’itinéraire manuel.'
            )
          );
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(new Error('Délai dépassé lors de la détection de votre position.'));
          return;
        }
        reject(new Error('Position actuelle indisponible pour le moment.'));
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  });
}

export async function createVoluntaryLocationShare(params: {
  userId: string;
  coords: UserCoordinates;
  purpose: string;
  durationMinutes: number;
}): Promise<LocationShare> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const cleanPurpose = params.purpose.trim().slice(0, 240);
  if (!cleanPurpose) {
    throw new Error('Veuillez préciser le motif du partage temporaire.');
  }

  const safeMinutes = Math.min(Math.max(params.durationMinutes, 15), 240);
  const expiresAt = new Date(Date.now() + safeMinutes * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from('location_shares')
    .insert({
      user_id: params.userId,
      recipient_role: 'spiritual_responsible',
      latitude: params.coords.latitude,
      longitude: params.coords.longitude,
      accuracy_meters: params.coords.accuracyMeters,
      purpose: cleanPurpose,
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as LocationShare;
}

export async function fetchMyActiveLocationShares(userId: string): Promise<LocationShare[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('location_shares')
    .select('*')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as LocationShare[];
}

export async function fetchActiveSharesForResponsible(): Promise<LocationShare[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('location_shares')
    .select('*')
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as LocationShare[];
}

export async function revokeLocationShare(shareId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase
    .from('location_shares')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', shareId)
    .eq('user_id', userId);

  if (error) throw new Error(error.message);
}
