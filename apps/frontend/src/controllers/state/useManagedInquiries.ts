import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../services/api";
import {
  getManagedInquiries,
  subscribeToInquiryChanges,
  type ManagedInquiries,
} from "../../services/inquiry.service";

export function useManagedInquiries(enabled: boolean) {
  const [data, setData] = useState<ManagedInquiries | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!enabled) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;

    try {
      const result = await getManagedInquiries(controller.signal);
      if (controller.signal.aborted) return;
      setData(result);
      setError(null);
    } catch (requestError) {
      if (controller.signal.aborted) return;
      if (requestError instanceof ApiError && [401, 403].includes(requestError.status ?? 0)) {
        setData(null);
      }
      setError(requestError instanceof Error ? requestError.message : "Không thể tải yêu cầu liên hệ.");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const refresh = () => { void reload(); };
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const unsubscribe = subscribeToInquiryChanges(refresh);
    refresh();

    // Reconcile events missed during disconnections or written by another API process.
    const fallback = window.setInterval(refreshIfVisible, 15_000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("online", refreshIfVisible);
    return () => {
      unsubscribe();
      window.clearInterval(fallback);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("online", refreshIfVisible);
      request.current?.abort();
    };
  }, [enabled, reload]);

  return { data: enabled ? data : null, error, reload };
}
