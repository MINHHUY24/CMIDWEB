import { useEffect, useState, type ReactNode } from "react";
import { AdminRealtime } from "../../services/admin-realtime";
import { AdminRealtimeContext } from "./admin-realtime-context";

export function AdminRealtimeProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [realtime] = useState(() => new AdminRealtime());
  const legacy = import.meta.env.VITE_ADMIN_REALTIME_LEGACY === "true";
  useEffect(() => {
    if (enabled && !legacy) return realtime.start();
  }, [enabled, legacy, realtime]);
  return <AdminRealtimeContext.Provider value={legacy ? null : realtime}>{children}</AdminRealtimeContext.Provider>;
}
