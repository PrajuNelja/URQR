import { useNavigate } from "@tanstack/react-router";

import { WaiterFloorPage } from "./Components/WaiterTabletFloorPage";
import type { WaiterFloorPageProps } from "./Types/waiterTablet.types";

export default function WaiterTablet({
  enableRealtime = true,
  onLogout,
}: WaiterFloorPageProps) {
  const navigate = useNavigate();

  const handleLogout = () => {
    if (onLogout) {
      onLogout();
      return;
    }
    void navigate({ to: "/login", replace: true });
  };

  return (
    <WaiterFloorPage
      enableRealtime={enableRealtime}
      onLogout={handleLogout}
    />
  );
}
