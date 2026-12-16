import { useNavigate } from "@tanstack/react-router";

import { WaiterMobileFloorPage } from "./Components/WaiterMobileFloorPage";
import type { WaiterMobileFloorPageProps } from "./Types/waiterMobile.types";

export default function WaiterMobile({
  enableRealtime = true,
  onLogout,
}: WaiterMobileFloorPageProps) {
  const navigate = useNavigate();

  const handleLogout = () => {
    if (onLogout) {
      onLogout();
      return;
    }
    void navigate({ to: "/login", replace: true });
  };

  return (
    <WaiterMobileFloorPage
      enableRealtime={enableRealtime}
      onLogout={handleLogout}
    />
  );
}
