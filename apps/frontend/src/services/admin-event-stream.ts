import { getApiBaseUrl } from "./api";
import { getAuthTabId } from "./auth-tab";

export function openAdminEventStream(path: string) {
  const apiUrl = getApiBaseUrl(path);
  if (!apiUrl || typeof window === "undefined" || typeof EventSource === "undefined") {
    return null;
  }

  const url = new URL(`${apiUrl.replace(/\/$/, "")}${path}`, window.location.origin);
  url.searchParams.set("tab", getAuthTabId());
  return new EventSource(url.toString(), { withCredentials: true });
}
