import type { ReactNode } from "react";
import { LogOut, Building2, ChevronDown } from "lucide-react";
import { getPlatformUsername } from "../Services/platformAdminApi";
import { platformAdminNavigation, type PlatformAdminSection } from "../Config/platformAdminNavigation";

const sectionTitles: Record<PlatformAdminSection, { title: string; subtitle: string }> = {
  overview: { title: "Platform overview", subtitle: "A live view of hotels, orders, and connected operations." },
  hotels: { title: "Hotels", subtitle: "Provision properties and manage their platform access." },
  groups: { title: "Hotel groups", subtitle: "Organize hotels into operational groups." },
  operations: { title: "Operations", subtitle: "Monitor device connectivity and outbox health." },
  audit: { title: "Audit log", subtitle: "Review platform changes across hotels." },
};

export function PlatformAdminShell({
  section,
  onNavigate,
  onLogout,
  children,
}: {
  section: PlatformAdminSection;
  onNavigate: (section: PlatformAdminSection) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const current = sectionTitles[section];

  return (
    <div className="pa-app">
      <aside className="pa-sidebar">
        <div className="pa-brand">
          <span className="pa-brand-mark"><Building2 size={21} /></span>
          <span className="pa-brand-copy"><strong>URQR</strong></span>
        </div>
        <div className="pa-sidebar-label">WORKSPACE</div>
        <nav className="pa-nav" aria-label="Platform administration">
          {platformAdminNavigation.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`pa-nav-item ${section === id ? "is-active" : ""}`} onClick={() => onNavigate(id)} aria-current={section === id ? "page" : undefined}>
              <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
              {section === id && <span className="pa-nav-active-mark" />}
            </button>
          ))}
        </nav>
        <div className="pa-sidebar-bottom">
          <button className="pa-user-menu" type="button" aria-label={`Signed in as ${getPlatformUsername()}`}>
            <span className="pa-avatar">{getPlatformUsername().slice(0, 1).toUpperCase()}</span>
            <span className="pa-user-copy"><strong>{getPlatformUsername()}</strong><small>Platform Admin</small></span>
            <ChevronDown size={15} />
          </button>
        </div>
      </aside>

      <div className="pa-main">
        <header className="pa-topbar">
          <div className="pa-topbar__title">
            <span className="pa-mobile-brand"><Building2 size={19} /> URQR</span>
            <span className="pa-breadcrumb">{current.title}</span>
          </div>
          <div className="pa-topbar__right">
            <button className="pa-icon-button pa-logout" onClick={onLogout} title="Sign out" aria-label="Sign out"><LogOut size={17} /><span>Sign out</span></button>
          </div>
        </header>

        <main className="pa-content">
          <div className="pa-content-heading">
            <div><div className="pa-eyebrow">PLATFORM ADMINISTRATION</div><h1>{current.title}</h1><p>{current.subtitle}</p></div>
          </div>
          {children}
        </main>

        <nav className="pa-mobile-nav" aria-label="Platform sections">
          {platformAdminNavigation.map(({ id, label, icon: Icon }) => (
            <button key={id} className={section === id ? "is-active" : ""} onClick={() => onNavigate(id)} aria-current={section === id ? "page" : undefined}>
              <Icon size={18} /><span>{label === "Hotel groups" ? "Groups" : label === "Overview" ? "Home" : label === "Operations" ? "Ops" : label === "Audit log" ? "Audit" : "Hotels"}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
