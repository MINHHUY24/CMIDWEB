import { createContext, useContext } from "react";
import type { PublicSiteSettings } from "../../services/site-settings.service";

type SiteSettingsContextValue = {
  settings: PublicSiteSettings;
  isLoading: boolean;
  reload: () => Promise<void>;
};

export const SiteSettingsContext = createContext<SiteSettingsContextValue | null>(
  null,
);

export function useSiteSettings() {
  const context = useContext(SiteSettingsContext);
  if (!context)
    throw new Error("useSiteSettings must be used inside SiteSettingsProvider.");
  return context;
}
