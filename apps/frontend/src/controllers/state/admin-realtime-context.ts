import { createContext, useContext } from "react";
import type { AdminRealtime } from "../../services/admin-realtime";

export const AdminRealtimeContext = createContext<AdminRealtime | null>(null);
export function useAdminRealtime() { return useContext(AdminRealtimeContext); }
