import { useEffect, useState } from "react";
import WaiterMobile from "./WaiterMobile";
import WaiterTablet from "./WaiterTablet";
import { useHotelEntitlements } from "../../lib/useHotelEntitlements";
import { PackageUpgradeScreen } from "../../components/Layout/PackageUpgradeScreen";

const MOBILE_QUERY = "(max-width: 760px)";

function getIsMobileViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(MOBILE_QUERY).matches;
}

export default function WaiterResponsivePage() {
  const [isMobile, setIsMobile] = useState<boolean>(getIsMobileViewport);
  const { hasModule, packageName } = useHotelEntitlements();

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia(MOBILE_QUERY);
    const onChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
    };
    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
    };
  }, []);

  if (!hasModule("WAITER_MOBILE") && !hasModule("WAITER_TABLET")) {
    return (
      <PackageUpgradeScreen
        requiredModule="Waiter Ordering"
        currentPackage={packageName}
      />
    );
  }

  if (!isMobile && !hasModule("WAITER_TABLET")) {
    return (
      <PackageUpgradeScreen
        requiredModule="Waiter Tablet"
        currentPackage={packageName}
      />
    );
  }

  return isMobile ? <WaiterMobile /> : <WaiterTablet />;
}
