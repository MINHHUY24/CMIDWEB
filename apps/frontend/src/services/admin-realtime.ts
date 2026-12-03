import { adminEventUrl } from "./admin-event-stream";

const IDLE_TIMEOUT_MS = 55_000;
const CONNECT_TIMEOUT_MS = 12_000;
const MAX_RETRY_MS = 30_000;

type Listener = (type: string) => void;

/** One instance per mounted admin session in this document. No cross-tab transport or cache. */
export class AdminRealtime {
  private readonly listeners = new Set<Listener>();

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  start() {
    const url = adminEventUrl("/admin/events");
    if (!url) return () => undefined;

    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let current: AbortController | undefined;
    let failures = 0;
    let wasReady = false;
    let pageHidden = false;

    const pause = () => {
      pageHidden = true;
      clearTimeout(retry);
      current?.abort();
    };
    const resume = () => { pageHidden = false; online(); };
    const stop = () => {
      stopped = true;
      pause();
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", resume);
    };
    const online = () => {
      if (stopped || pageHidden || current) return;
      clearTimeout(retry);
      retry = setTimeout(() => void connect(), Math.random() * 800);
    };

    const connect = async () => {
      if (stopped || pageHidden || current || !navigator.onLine) return;
      const controller = new AbortController();
      current = controller;
      let timer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
      let retryAfter = 0;
      try {
        const response = await fetch(url, {
          credentials: "include",
          cache: "no-store",
          headers: { Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if ([401, 403, 404].includes(response.status)) {
          if (response.status === 401 || response.status === 403) this.dispatch('resync');
          stop();
          return;
        }
        if (response.status === 429) {
          retryAfter = Math.min(60_000, (Number(response.headers.get("Retry-After")) || 10) * 1000);
        }
        if (!response.ok || !response.body || !response.headers.get("Content-Type")?.startsWith("text/event-stream")) return;

        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        let type = "";
        const resetIdleTimer = () => {
          clearTimeout(timer);
          timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
        };
        try {
          resetIdleTimer();
          while (!controller.signal.aborted) {
            const { value, done } = await reader.read();
            if (done || controller.signal.aborted) break;
            buffer += value;
            for (let newline = buffer.indexOf("\n"); newline !== -1; newline = buffer.indexOf("\n")) {
              const line = buffer.slice(0, newline).replace(/\r$/, "");
              buffer = buffer.slice(newline + 1);
              if (line.startsWith("event:")) type = line.slice(6).trim();
              if (line !== "" || !type) continue;
              resetIdleTimer();
              if (type === "heartbeat") failures = 0;
              if (type === "ready") {
                if (wasReady) this.dispatch("resync");
                wasReady = true;
              } else if (type !== "heartbeat") {
                this.dispatch(type);
              }
              type = "";
            }
            if (buffer.length > 4096) break;
          }
        } finally {
          void reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
      } catch {
        // Offline, lagged or restarted streams are retried with backoff.
      } finally {
        clearTimeout(timer);
        controller.abort();
        current = undefined;
        if (!stopped && !pageHidden && navigator.onLine) {
          const delay = Math.max(retryAfter, Math.min(MAX_RETRY_MS, 750 * 2 ** Math.min(failures++, 6)));
          retry = setTimeout(() => void connect(), delay + Math.random() * Math.min(1000, delay));
        }
      }
    };

    window.addEventListener("online", online);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", resume);
    // StrictMode's initial setup/cleanup runs before an HTTP stream is opened.
    retry = setTimeout(() => void connect(), 0);
    return stop;
  }

  private dispatch(type: string) {
    for (const listener of this.listeners) listener(type);
  }
}
