import { useCallback, useEffect, useState } from "react";

import type {
  LiveTableStatusDto,
  WaiterKitchenTicket,
  WaiterMobileScreen,
  WaiterMobileTab,
} from "../Types/waiterMobile.types";

/**
 * Coordinates full-screen mobile navigation across Floor, Ready, Calls,
 * Items, KOT Basket, Order Details, and Payment Settlement screens.
 */
export function useWaiterMobileNavigation(
  liveTables: LiveTableStatusDto[],
  readyTickets: WaiterKitchenTicket[] = [],
  unvacatedCancelledChairCodes?: Set<string>,
) {
  const [screen, setScreen] = useState<WaiterMobileScreen>({ view: "floor" });
  const [orderedChairCodes, setOrderedChairCodes] = useState<Set<string>>(
    () => new Set(),
  );

  const pushScreen = useCallback((next: WaiterMobileScreen) => {
    setScreen(next);
    if (typeof window !== "undefined" && typeof window.history?.pushState === "function") {
      try {
        window.history.pushState({ waiterMobileScreen: next }, "");
      } catch {
        // Ignore history restrictions in embedded/test environments
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as { waiterMobileScreen?: WaiterMobileScreen } | null;
      if (state?.waiterMobileScreen) {
        setScreen(state.waiterMobileScreen);
      } else {
        setScreen({ view: "floor" });
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const openTab = useCallback(
    (tab: WaiterMobileTab) => {
      pushScreen({ view: tab });
    },
    [pushScreen],
  );

  const openChair = useCallback(
    (chairCode: string) => {
      const matched = liveTables.find((t) => t.tableCode === chairCode);
      const hasTicket = readyTickets.some(
        (t) => (t.chairCode ?? t.tableCode) === chairCode,
      );
      const hasPendingCancel = Boolean(
        unvacatedCancelledChairCodes?.has(chairCode.trim().toUpperCase()),
      );
      const hasPlacedOrder =
        orderedChairCodes.has(chairCode) ||
        hasTicket ||
        hasPendingCancel ||
        Boolean(
          matched &&
            (matched.floorState !== "FREE" || Boolean(matched.orderId || matched.billGroupId)),
        );

      if (hasPlacedOrder) {
        pushScreen({ view: "order", chairCode });
        return;
      }
      pushScreen({ view: "items", chairCode, returnTo: "floor" });
    },
    [
      liveTables,
      orderedChairCodes,
      pushScreen,
      readyTickets,
      unvacatedCancelledChairCodes,
    ],
  );

  const openAddMoreItems = useCallback(
    (chairCode: string) => {
      pushScreen({ view: "items", chairCode, returnTo: "order" });
    },
    [pushScreen],
  );

  const openBasket = useCallback(
    (chairCode: string, returnTo: "floor" | "order") => {
      pushScreen({ view: "basket", chairCode, returnTo });
    },
    [pushScreen],
  );

  const openOrderDetails = useCallback((chairCode: string) => {
    setOrderedChairCodes((prev) => {
      if (prev.has(chairCode)) return prev;
      const next = new Set(prev);
      next.add(chairCode);
      return next;
    });
    setScreen({ view: "order", chairCode });
  }, []);

  const clearChairOrderedFlag = useCallback((chairCode: string) => {
    setOrderedChairCodes((prev) => {
      if (!prev.has(chairCode)) return prev;
      const next = new Set(prev);
      next.delete(chairCode);
      return next;
    });
  }, []);

  const openPayment = useCallback(
    (chairCode: string) => {
      pushScreen({ view: "payment", chairCode });
    },
    [pushScreen],
  );

  const backToFloor = useCallback(() => {
    setScreen({ view: "floor" });
  }, []);

  const backFromItems = useCallback(() => {
    setScreen((prev) => {
      if (prev.view === "items" && prev.returnTo === "order") {
        return { view: "order", chairCode: prev.chairCode };
      }
      return { view: "floor" };
    });
  }, []);

  const backFromBasket = useCallback(() => {
    setScreen((prev) => {
      if (prev.view === "basket") {
        return { view: "items", chairCode: prev.chairCode, returnTo: prev.returnTo };
      }
      return { view: "floor" };
    });
  }, []);

  const backFromPayment = useCallback(() => {
    setScreen((prev) => {
      if (prev.view === "payment") {
        return { view: "order", chairCode: prev.chairCode };
      }
      return { view: "floor" };
    });
  }, []);

  const activeTab: WaiterMobileTab =
    screen.view === "ready" || screen.view === "calls" ? screen.view : "floor";

  const showTopAndBottomBars =
    screen.view === "floor" || screen.view === "ready" || screen.view === "calls";

  return {
    screen,
    activeTab,
    showTopAndBottomBars,
    openTab,
    openChair,
    openAddMoreItems,
    openBasket,
    openOrderDetails,
    clearChairOrderedFlag,
    openPayment,
    backToFloor,
    backFromItems,
    backFromBasket,
    backFromPayment,
  };
}
