import { useEffect, useState } from "react";
import { KitchenBoard } from "./Components/KitchenBoard";
import { KitchenHeader } from "./Components/KitchenHeader";
import { KitchenProfileDialog } from "./Components/KitchenProfileDialog";
import { KitchenLoginOverlay } from "./Components/KitchenLoginOverlay";
import { KitchenTouchKeyboard } from "./Components/KitchenTouchKeyboard";
import { LogoutConfirmation } from "./Components/LogoutConfirmation";
import { MenuManagement } from "./Components/MenuManagement";
import { ToastViewport } from "./Components/ToastViewport";
import { useKitchenBoard } from "./Hooks/useKitchenBoard";
import { useKitchenMenu } from "./Hooks/useKitchenMenu";
import { useKitchenSession } from "./Hooks/useKitchenSession";
import { useToast } from "./Hooks/useToast";
import { playKitchenChime, primeKitchenAudio, type KitchenStation } from "./Config/kitchenConfig";

export default function Kitchen() {
  const { session, signIn, signOut, isSigningIn, loginError } = useKitchenSession();
  const { toasts, showToast, dismissToast } = useToast();
  const [activeScreen, setActiveScreen] = useState<"kitchen" | "menu">("kitchen");
  const [station, setStation] = useState<KitchenStation>("ALL");
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine !== false : true,
  );
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);
  const board = useKitchenBoard(Boolean(session), showToast, soundEnabled, station, isOnline, session?.hotelId, session?.role);
  const menu = useKitchenMenu({ enabled: Boolean(session), isOnline, showToast });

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
            isOnline={isOnline}
            isConnected={board.isRealtimeConnected}
            soundEnabled={soundEnabled}
            onScreenChange={(nextScreen) => {
              if (nextScreen !== "menu") setIsKeyboardOpen(false);
              setActiveScreen(nextScreen);
            }}
            onToggleSound={() => {
              primeKitchenAudio();
              setSoundEnabled((enabled) => !enabled);
            }}
            onRefresh={board.refresh}
            onOpenProfile={() => setProfileOpen(true)}
            onLogout={() => setLogoutOpen(true)}
          />
          {activeScreen === "kitchen" ? (
            <KitchenBoard
              tickets={board.tickets}
              isLoading={board.isLoading}
              error={board.error}
              isOnline={isOnline}
              isConnected={board.isRealtimeConnected}
              now={board.now}
              serverNow={board.serverNow}
              role={session.role}
              station={station}
              onStationChange={setStation}
              updatingKeys={board.updatingKeys}
              onRefresh={board.refresh}
              onAdvanceItem={board.advanceItem}
              onAdvanceTicket={board.advanceTicket}
              onVanishItem={board.vanishCancelledItem}
              onVanishAll={board.vanishAllCancelledItems}
              searchQuery={board.searchQuery}
              onSearchQueryChange={board.setSearchQuery}
              cancelledAlert={board.cancelledAlert}
              onDismissCancelledAlert={board.dismissCancelledAlert}
            />
          ) : (
            <MenuManagement
              items={menu.items}
              totalItemCount={menu.availableCount + menu.unavailableCount}
              search={menu.search}
              onSearchChange={menu.setSearch}
              isLoading={menu.isLoading}
              error={menu.error}
              isOnline={isOnline}
              canEdit={session.role === "MANAGER" || session.role === "COOK"}
              updatingIds={menu.updatingIds}
              onToggleAvailability={menu.toggleAvailability}
              isKeyboardOpen={isKeyboardOpen}
              onOpenKeyboard={() => setIsKeyboardOpen(true)}
              onToggleKeyboard={() => setIsKeyboardOpen((prev) => !prev)}
              onBack={() => {
                setIsKeyboardOpen(false);
                setActiveScreen("kitchen");
              }}
            />
          )}
          <KitchenTouchKeyboard
            isOpen={activeScreen === "menu" && isKeyboardOpen}
            onKeyPress={(key) => menu.setSearch(menu.search + key)}
            onBackspace={() => menu.setSearch(menu.search.slice(0, -1))}
            onClear={() => menu.setSearch("")}
            onDone={() => setIsKeyboardOpen(false)}
          />
        </div>
      )}
      <LogoutConfirmation
        open={logoutOpen}
        username={session?.username ?? "Cook"}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => void handleLogout()}
      />
      {profileOpen && session && <KitchenProfileDialog session={session} onClose={() => setProfileOpen(false)} />}
    </div>
  );
}
