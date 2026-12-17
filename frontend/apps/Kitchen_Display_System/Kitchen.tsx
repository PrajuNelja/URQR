import { useState } from "react";
import { KitchenBoard } from "./Components/KitchenBoard";
import { KitchenHeader } from "./Components/KitchenHeader";
import { KitchenLoginOverlay } from "./Components/KitchenLoginOverlay";
import { LogoutConfirmation } from "./Components/LogoutConfirmation";
import { MenuManagement } from "./Components/MenuManagement";
import { ToastViewport } from "./Components/ToastViewport";
import { useKitchenBoard } from "./Hooks/useKitchenBoard";
import { useKitchenMenu } from "./Hooks/useKitchenMenu";
import { useKitchenSession } from "./Hooks/useKitchenSession";
import { useToast } from "./Hooks/useToast";
import { KITCHEN_THEME_STORAGE_KEY, playKitchenChime } from "./Config/kitchenConfig";

export default function Kitchen() {
  const { session, signIn, signOut, isSigningIn, loginError } = useKitchenSession();
  const { toasts, showToast, dismissToast } = useToast();
  const [activeScreen, setActiveScreen] = useState<"kitchen" | "menu">("kitchen");
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    const stored = localStorage.getItem(KITCHEN_THEME_STORAGE_KEY);
    return stored === "light" ? "light" : "dark";
  });
  const board = useKitchenBoard(Boolean(session), showToast, soundEnabled);
  const menu = useKitchenMenu({ enabled: Boolean(session) && activeScreen === "menu", showToast });

  const handleSignIn = async (username: string, password: string) => {
    const nextSession = await signIn(username, password);
    if (nextSession) {
      if (soundEnabled) playKitchenChime();
      showToast("Signed in as " + nextSession.username, "success");
    }
    return nextSession;
  };

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem(KITCHEN_THEME_STORAGE_KEY, next);
  };

  const handleLogout = async () => {
    await signOut();
    setLogoutOpen(false);
    setActiveScreen("kitchen");
    showToast(`${session?.username ?? "Cook"} logged out`, "info");
  };

  return (
    <div className={`kds-root dashboard-shell theme-${theme}${theme === "dark" ? " dark" : ""}`}>
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      {!session ? (
        <KitchenLoginOverlay
          onSubmit={handleSignIn}
          isSubmitting={isSigningIn}
          error={loginError}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <div className="kds-screen">
          <KitchenHeader
            session={session}
            activeScreen={activeScreen}
            activeOrderCount={board.activeCount}
            unavailableCount={menu.unavailableCount}
            isConnected={board.isRealtimeConnected}
            soundEnabled={soundEnabled}
            onScreenChange={setActiveScreen}
            onToggleTheme={toggleTheme}
            onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
            onRefresh={board.refresh}
            onLogout={() => setLogoutOpen(true)}
          />
          {activeScreen === "kitchen" ? (
            <KitchenBoard
              tickets={board.tickets}
              isLoading={board.isLoading}
              error={board.error}
              isConnected={board.isRealtimeConnected}
              now={board.now}
              role={session.role}
              updatingKeys={board.updatingKeys}
              onRefresh={board.refresh}
              onAdvanceItem={board.advanceItem}
              onAdvanceTicket={board.advanceTicket}
            />
          ) : (
            <MenuManagement
              items={menu.items}
              search={menu.search}
              onSearchChange={menu.setSearch}
              isLoading={menu.isLoading}
              error={menu.error}
              canEdit={session.role === "MANAGER" || session.role === "COOK"}
              updatingIds={menu.updatingIds}
              onToggleAvailability={menu.toggleAvailability}
            />
          )}
        </div>
      )}
      <LogoutConfirmation
        open={logoutOpen}
        username={session?.username ?? "Cook"}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => void handleLogout()}
      />
    </div>
  );
}
