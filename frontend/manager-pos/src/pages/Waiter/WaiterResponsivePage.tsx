import { useEffect, useState } from "react";
import { WaiterFloorPage } from "./WaiterFloorPage";
import WaiterTablet from "./WaiterTablet";

const MOBILE_QUERY = "(max-width: 767px)";

function getIsMobileViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(MOBILE_QUERY).matches;
}

export default function WaiterResponsivePage() {
  const [isMobile, setIsMobile] = useState<boolean>(getIsMobileViewport);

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

  return isMobile ? <WaiterFloorPage /> : <WaiterTablet />;
}
