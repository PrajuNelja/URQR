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
import { playKitchenChime, type KitchenStation } from "./Config/kitchenConfig";

export default function Kitchen() {
  const { session, signIn, signOut, isSigningIn, loginError } = useKitchenSession();
  const { toasts, showToast, dismissToast } = useToast();
  const [activeScreen, setActiveScreen] = useState<"kitchen" | "menu">("kitchen");
  const [station, setStation] = useState<KitchenStation>("ALL");
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const board = useKitchenBoard(Boolean(session), showToast, soundEnabled, station);
  const menu = useKitchenMenu({ enabled: Boolean(session) && activeScreen === "menu", showToast });

  const handleSignIn = async (username: string, password: string) => {
    const nextSession = await signIn(username, password);
    if (nextSession) {
      if (soundEnabled) playKitchenChime();
      showToast("Signed in as " + nextSession.username, "success");
    }
    return nextSession;
  };

  const handleLogout = async () => {
    await signOut();
    setLogoutOpen(false);
    setActiveScreen("kitchen");
    showToast(`${session?.username ?? "Cook"} logged out`, "info");
  };

  return (
    <div className="kds-root dashboard-shell theme-light">
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      {!session ? (
        <KitchenLoginOverlay
          onSubmit={handleSignIn}
          isSubmitting={isSigningIn}
          error={loginError}
        />
      ) : (
        <div className={`kds-screen${activeScreen === "menu" ? " menu-screen" : ""}`}>
          <KitchenHeader
            session={session}
            activeScreen={activeScreen}
            station={station}
            isConnected={board.isRealtimeConnected}
            soundEnabled={soundEnabled}
            onScreenChange={setActiveScreen}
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
              station={station}
              onStationChange={setStation}
              updatingKeys={board.updatingKeys}
              onRefresh={board.refresh}
              onAdvanceItem={board.advanceItem}
              onAdvanceTicket={board.advanceTicket}
              onVanishItem={board.vanishCancelledItem}
            />
          ) : (
            <MenuManagement
              items={menu.items}
              totalItemCount={menu.availableCount + menu.unavailableCount}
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
