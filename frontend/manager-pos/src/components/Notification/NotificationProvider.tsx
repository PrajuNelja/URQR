// src/components/Notification/NotificationProvider.tsx
import { useCallback, useMemo } from "react";
import type {
  NotificationProviderProps,
  NotificationContextValue,
} from "./Notification.types";
import { NotificationContext } from "./NotificationContext";

export const NotificationProvider = ({
  children,
}: NotificationProviderProps) => {
  const noop = useCallback(() => {}, []);

  const value = useMemo<NotificationContextValue>(
    () => ({
      notify: noop,
      success: noop,
      error: noop,
      info: noop,
      warning: noop,
      dismiss: noop,
      dismissAll: noop,
    }),
    [noop],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};

export default NotificationProvider;