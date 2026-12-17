import { useState } from "react";
import { usePlatformAdminSession } from "./Hooks/usePlatformAdminSession";
import { PlatformAdminLogin } from "./Components/PlatformAdminLogin";
import { PlatformAdminShell } from "./Components/PlatformAdminShell";
import { PlatformAdminOverview } from "./Components/PlatformAdminOverview";
import { PlatformAdminHotels } from "./Components/PlatformAdminHotels";
import { PlatformAdminGroups } from "./Components/PlatformAdminGroups";
import { PlatformAdminOperations } from "./Components/PlatformAdminOperations";
import { PlatformAdminAudit } from "./Components/PlatformAdminAudit";
import type { PlatformAdminSection } from "./Config/platformAdminNavigation";
import "./platformAdmin.css";

export default function PlatformAdmin() {
  const session = usePlatformAdminSession();
  const [section, setSection] = useState<PlatformAdminSection>("overview");

  if (!session.authenticated) return <PlatformAdminLogin onLogin={session.login} />;

  return (
    <PlatformAdminShell section={section} onNavigate={setSection} onLogout={session.logout}>
      {section === "overview" && <PlatformAdminOverview onNavigate={setSection} />}
      {section === "hotels" && <PlatformAdminHotels />}
      {section === "groups" && <PlatformAdminGroups />}
      {section === "operations" && <PlatformAdminOperations />}
      {section === "audit" && <PlatformAdminAudit />}
    </PlatformAdminShell>
  );
}
