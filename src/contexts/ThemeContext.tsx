import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ThemeMode } from '../types/domain';

const STORAGE_KEY = 'citrag_theme_mode_v1';

interface ThemeContextValue {
  themeMode: ThemeMode;
  resolvedTheme: 'ivory' | 'dark';
  setThemeMode: (mode: ThemeMode) => void;
}

function readInitialMode(): ThemeMode {
  if (typeof window === 'undefined') return 'ivory';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'ivory' || saved === 'dark' || saved === 'auto') {
      return saved;
    }
  } catch {
    // Ignore storage read restrictions
  }
  return 'ivory';
}

function resolveSystemTheme(): 'ivory' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'ivory';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'ivory';
}

const ThemeContext = createContext<ThemeContextValue>({
  themeMode: 'ivory',
  resolvedTheme: 'ivory',
  setThemeMode: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeMode, setThemeModeState] = useState<ThemeMode>(readInitialMode);
  const [systemTheme, setSystemTheme] = useState<'ivory' | 'dark'>(resolveSystemTheme);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemTheme(mq.matches ? 'dark' : 'ivory');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: 'ivory' | 'dark' =
    themeMode === 'auto' ? systemTheme : themeMode;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'ivory');
    }
  }, [resolvedTheme]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, mode);
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ themeMode, resolvedTheme, setThemeMode }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
