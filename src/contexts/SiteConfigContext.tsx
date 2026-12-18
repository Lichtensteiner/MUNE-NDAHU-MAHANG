import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_FEATURE_FLAGS,
  fetchPublicSiteConfig,
  type PublicSiteConfig,
} from '../services/cmsPublicService';

interface SiteConfigContextValue extends PublicSiteConfig {
  refreshSiteConfig: () => Promise<void>;
  isFeatureEnabled: (key: string) => boolean;
  getSetting: (key: string, fallback: string) => string;
}

const SiteConfigContext = createContext<SiteConfigContextValue>({
  features: { ...DEFAULT_FEATURE_FLAGS },
  featureList: [],
  settings: {},
  cmsReady: false,
  refreshSiteConfig: async () => {},
  isFeatureEnabled: (key) => DEFAULT_FEATURE_FLAGS[key] ?? true,
  getSetting: (_key, fallback) => fallback,
});

export const SiteConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<PublicSiteConfig>({
    features: { ...DEFAULT_FEATURE_FLAGS },
    featureList: [],
    settings: {},
    cmsReady: false,
  });

  const refreshSiteConfig = useCallback(async () => {
    try {
      const next = await fetchPublicSiteConfig();
      setConfig(next);
    } catch {
      // Conserve la configuration par défaut en cas d'indisponibilité réseau
    }
  }, []);

  useEffect(() => {
    void refreshSiteConfig();
  }, [refreshSiteConfig]);

  const isFeatureEnabled = useCallback(
    (key: string) => config.features[key] ?? DEFAULT_FEATURE_FLAGS[key] ?? true,
    [config.features]
  );

  const getSetting = useCallback(
    (key: string, fallback: string) => {
      const val = config.settings[key];
      return val && val.trim().length > 0 ? val : fallback;
    },
    [config.settings]
  );

  return (
    <SiteConfigContext.Provider
      value={{
        ...config,
        refreshSiteConfig,
        isFeatureEnabled,
        getSetting,
      }}
    >
      {children}
    </SiteConfigContext.Provider>
  );
};

export function useSiteConfig(): SiteConfigContextValue {
  return useContext(SiteConfigContext);
}
