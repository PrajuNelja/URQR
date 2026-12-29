import { useEffect, useState, useRef } from "react";
import { useRoutedPrintDispatcher } from "./lib/bridge/routedPrintDispatcher";
import AppRouter from "./AppRouter";
import { NotificationProvider } from "./components/Notification/NotificationProvider";
import WindowControls from "./components/WindowControls/WindowControls";
import { ErrorBoundary } from "./components/ErrorBoundary/ErrorBoundary";
import { NetworkBanner } from "./components/NetworkBanner/NetworkBanner"; // <-- ADDED THIS
import { bridgeClient, isTauriRuntime } from "./lib/bridge/bridgeClient";

// ADD THESE IMPORTS
import { useAuthStore } from "./lib/authStore"; 
import { useCartStore } from "./lib/cartStore";
import { teardownCentrifugoSession } from "./lib/centrifugo/centrifugoClient";
import { apiClient } from "./lib/apiClient";
import { decodeJWT } from "./lib/jwt";
import axios from "axios";
import { SessionTimeoutModal } from "./components/PopupModal/SessionTimeoutModal";
import { useNotification } from "./components/Notification/useNotification";

function App() {
  useEffect(() => {
    const isLocalBrowser =
      import.meta.env.MODE !== "test" &&
      typeof window !== "undefined" &&
      (Boolean(import.meta.env.VITE_BRIDGE_WS_URL) ||
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1");
    if (!isTauriRuntime() && !isLocalBrowser) {
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return;
    }

    let active = true;
    void bridgeClient
      .connect()
      .then(() => {
        if (active) {
          console.info("Connected to the local URQR Bridge");
        }
      })
      .catch((error: unknown) => {
        if (active && import.meta.env.DEV) {
          console.warn("Could not connect to the local URQR Bridge", error);
        }
      });

    return () => {
      active = false;
      bridgeClient.disconnect();
    };
  }, []);

  return (
    <div className="min-h-screen bg-app-bg text-primary">
      <NetworkBanner /> {/* <-- ADDED THIS HERE */}
      <WindowControls />
      <ErrorBoundary>
        <NotificationProvider>
          <AppContent /> {/* <-- We wrap the router here to use the notification hook */}
        </NotificationProvider>
      </ErrorBoundary>
    </div>
  );
}

// ==========================================
// INNER COMPONENT FOR SESSION TIMEOUT
// ==========================================
function AppContent() {
  const accessToken = useAuthStore((state) => state.accessToken);
  useRoutedPrintDispatcher(accessToken);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const notification = useNotification();
  
  const [isTimeoutOpen, setIsTimeoutOpen] = useState(false);
  const isExpiringRef = useRef(false);

  // 1. Listen for real session expiration event from apiClient / auth interceptor
  useEffect(() => {
    const handleSessionExpired = () => {
      setIsTimeoutOpen(true);
    };

    window.addEventListener("urqr:session-expired", handleSessionExpired);
    return () => {
      window.removeEventListener("urqr:session-expired", handleSessionExpired);
    };
  }, []);

  // 2. Preemptive warning before JWT expires (if not refreshed silently)
  useEffect(() => {
    if (!accessToken) return;

    try {
      const payload = decodeJWT(accessToken);
      if (!payload || !payload.exp) return;

      const expirationTimeMs = payload.exp * 1000;

      const checkTime = () => {
        const timeLeftMs = expirationTimeMs - Date.now();

        // Trigger warning modal 60 seconds before expiry
        if (timeLeftMs <= 60000 && timeLeftMs > 0) {
          if (!isExpiringRef.current) {
            isExpiringRef.current = true;
            setIsTimeoutOpen(true);
          }
        } 
        // Token has expired completely
        else if (timeLeftMs <= 0) {
          setIsTimeoutOpen(true);
        }
      };

      checkTime();
      const interval = setInterval(checkTime, 5000); // Check every 5 seconds

      return () => clearInterval(interval);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error("Failed to parse JWT for session timeout", err);
      }
    }
  }, [accessToken]);

  const handleLogoutTeardown = () => {
    setIsTimeoutOpen(false);
    isExpiringRef.current = false;
    // Wipe in-memory cart, realtime stream, and held carts to ensure zero stale leaks
    teardownCentrifugoSession();
    useCartStore.setState({ items: [], heldCarts: [] });
    clearAuth();
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      try {
        window.location.href = "/login";
      } catch {
        // Ignore navigation error in test environments
      }
    }
  };

  const handleExtendSession = async () => {
    try {
      const storedRefreshToken = localStorage.getItem("refresh_token");
      if (!storedRefreshToken) {
        notification.error("No refresh token available. Please sign in again.");
        handleLogoutTeardown();
        return;
      }
      const response = await axios.post(
        `${apiClient.defaults.baseURL}/auth/refresh`,
        { refreshToken: storedRefreshToken }
      );
      const newToken = response.data.accessToken;
      const newRefreshToken = response.data.refreshToken;
      useAuthStore.getState().setAuth(newToken, newRefreshToken);
      setIsTimeoutOpen(false);
      isExpiringRef.current = false;
      notification.success("Session extended successfully.");
    } catch {
      notification.error("Session expired. Please sign in again.");
      handleLogoutTeardown();
    }
  };

  return (
    <>
      <AppRouter />
      
      <SessionTimeoutModal
        isOpen={isTimeoutOpen}
        onClose={() => {
          setIsTimeoutOpen(false);
          isExpiringRef.current = false;
        }}
        initialSeconds={60}
        onExtend={handleExtendSession}
        onLogout={handleLogoutTeardown}
      />
    </>
  );
}

export default App;