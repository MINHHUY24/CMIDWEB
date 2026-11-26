import { createContext, useContext } from "react";

type HelpdeskNotificationContextValue = {
  unreadTicketIds: string[];
  markTicketAsRead: (ticketId: string) => void;
};

export const HelpdeskNotificationContext =
  createContext<HelpdeskNotificationContextValue>({
    unreadTicketIds: [],
    markTicketAsRead: () => undefined,
  });

export function useHelpdeskNotifications() {
  return useContext(HelpdeskNotificationContext);
}
