import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(matchStandalone || iosStandalone);
}

export function detectIOSDevice(userAgent?: string, platform?: string, maxTouchPoints = 0): boolean {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  const plat = (
    platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')
  ).toLowerCase();
  const touchPoints =
    maxTouchPoints || (typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0);

  if (/iphone|ipad|ipod/.test(ua)) return true;
  // iPadOS 13+ se présente parfois comme MacIntel avec écran tactile
  if (plat === 'macintel' && touchPoints > 1) return true;
  return false;
}

export const PWA_DISMISS_STORAGE_KEY = 'citrag_pwa_prompt_dismissed_at';
export const PWA_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

const AUTO_PROMPT_EXCLUDED_PREFIXES = [
  '/connexion',
  '/inscription',
  '/reinitialiser-mot-de-passe',
  '/choisir-espace',
  '/espace-patient',
  '/espace-direction-spirituelle',
  '/espace-responsable',
  '/administration',
  '/visioconference',
];

export function shouldShowAutoInstallPromptOnPath(pathname: string): boolean {
  const clean = pathname.trim().toLowerCase();
  return !AUTO_PROMPT_EXCLUDED_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export function isPromptDismissedRecently(
  storedTimestamp: string | null | undefined,
  now = Date.now(),
  cooldownMs = PWA_DISMISS_COOLDOWN_MS
): boolean {
  if (!storedTimestamp) return false;
  const parsed = Number(storedTimestamp);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > now + 60_000) return false;
  return now - parsed < cooldownMs;
}

function readDismissedState(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return isPromptDismissedRecently(window.localStorage.getItem(PWA_DISMISS_STORAGE_KEY));
  } catch {
    return false;
  }
}

function writeDismissedTimestamp(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PWA_DISMISS_STORAGE_KEY, String(Date.now()));
  } catch {
    // Stockage local indisponible : on ignore proprement
  }
}

function clearDismissedTimestamp(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PWA_DISMISS_STORAGE_KEY);
  } catch {
    // Stockage local indisponible : on ignore proprement
  }
}

// État partagé entre tous les composants utilisant usePWAInstall()
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedIsInstalled = false;
let sharedIsAutoPromptDismissed = false;
let sharedListenersBound = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  for (const listener of subscribers) {
    listener();
  }
}

function bindGlobalPWAListeners() {
  if (sharedListenersBound || typeof window === 'undefined') return;
  sharedListenersBound = true;
  sharedIsInstalled = detectStandaloneMode();
  sharedIsAutoPromptDismissed = readDismissedState();

  const mediaQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)')
      : null;

  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    sharedDeferredPrompt = event as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    clearDismissedTimestamp();
    notifySubscribers();
  });

  mediaQuery?.addEventListener?.('change', (event: MediaQueryListEvent) => {
    if (event.matches) {
      sharedIsInstalled = true;
      sharedDeferredPrompt = null;
      clearDismissedTimestamp();
      notifySubscribers();
    }
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneMode());
  const [isIOS, setIsIOS] = useState<boolean>(() => detectIOSDevice());
  const [isAutoPromptDismissed, setIsAutoPromptDismissed] = useState<boolean>(() =>
    readDismissedState()
  );

  useEffect(() => {
    bindGlobalPWAListeners();
    const sync = () => {
      setDeferredPrompt(sharedDeferredPrompt);
      setIsInstalled(sharedIsInstalled || detectStandaloneMode());
      setIsAutoPromptDismissed(sharedIsAutoPromptDismissed);
    };
    setIsIOS(detectIOSDevice());
    sync();
    subscribers.add(sync);
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const dismissAutoPrompt = useCallback(() => {
    sharedIsAutoPromptDismissed = true;
    writeDismissedTimestamp();
    notifySubscribers();
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const promptEvent = sharedDeferredPrompt;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      // Dans Chromium, un événement beforeinstallprompt ne peut être consommé qu'une fois
      sharedDeferredPrompt = null;
      if (outcome === 'accepted') {
        sharedIsInstalled = true;
        clearDismissedTimestamp();
        notifySubscribers();
        return true;
      }
      sharedIsAutoPromptDismissed = true;
      writeDismissedTimestamp();
      notifySubscribers();
      return false;
    } catch {
      return false;
    }
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isStandalone: isInstalled,
    isIOS,
    isAutoPromptDismissed,
    dismissAutoPrompt,
    install,
  };
}
