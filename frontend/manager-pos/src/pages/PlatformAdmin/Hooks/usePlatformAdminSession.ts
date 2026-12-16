import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { clearPlatformSession, hasPlatformSession, platformAdminApi } from "../Services/platformAdminApi";

export function usePlatformAdminSession() {
  const [authenticated, setAuthenticated] = useState(hasPlatformSession);
  const queryClient = useQueryClient();

  useEffect(() => {
    const onExpired = () => {
      queryClient.removeQueries({ queryKey: ["platform-admin"] });
      setAuthenticated(false);
    };
    window.addEventListener("urqr:platform-session-expired", onExpired);
    return () => window.removeEventListener("urqr:platform-session-expired", onExpired);
  }, [queryClient]);

  return {
    authenticated,
    login: async (username: string, password: string) => {
      await platformAdminApi.login(username, password);
      setAuthenticated(true);
    },
    logout: () => {
      clearPlatformSession();
      queryClient.removeQueries({ queryKey: ["platform-admin"] });
      setAuthenticated(false);
    },
  };
}
