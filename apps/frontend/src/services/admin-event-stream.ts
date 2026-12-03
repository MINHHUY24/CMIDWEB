import { getApiBaseUrl } from "./api";
import { getAuthTabId } from "./auth-tab";

export function openAdminEventStream(path: string) {
  const url = adminEventUrl(path);
  return url && typeof EventSource !== "undefined"
    ? new EventSource(url, { withCredentials: true })
    : null;
}

export function adminEventUrl(path: string) {
  const apiUrl = getApiBaseUrl(path);
  if (!apiUrl || typeof window === "undefined") return null;
  const url = new URL(`${apiUrl.replace(/\/$/, "")}${path}`, window.location.origin);
  url.searchParams.set("tab", getAuthTabId());
  return url.toString();
}
