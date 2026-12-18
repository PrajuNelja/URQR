import { useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { LogOut, Building2, ChevronDown, X } from "lucide-react";
import { getPlatformUsername } from "../Services/platformAdminApi";
import { platformAdminNavigation, type PlatformAdminSection } from "../Config/platformAdminNavigation";

const sectionTitles: Record<PlatformAdminSection, { title: string }> = {
  overview: { title: "Platform overview" },
  hotels: { title: "Hotels" },
  groups: { title: "Hotel groups" },
  operations: { title: "Operations" },
  audit: { title: "Audit log" },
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
  const [isLogoutConfirmationOpen, setIsLogoutConfirmationOpen] = useState(false);
  const signOutButtonRef = useRef<HTMLButtonElement>(null);
  const cancelLogoutButtonRef = useRef<HTMLButtonElement>(null);

  function closeLogoutConfirmation() {
    setIsLogoutConfirmationOpen(false);
    window.requestAnimationFrame(() => signOutButtonRef.current?.focus());
  }

  function handleLogoutDialogKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      closeLogoutConfirmation();
    }
  }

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
            <span className="pa-user-copy"><strong>{getPlatformUsername()}</strong></span>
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
            <button ref={signOutButtonRef} className="pa-icon-button pa-logout" onClick={() => setIsLogoutConfirmationOpen(true)} title="Sign out" aria-label="Sign out"><LogOut size={17} /><span>Sign out</span></button>
          </div>
        </header>

        <main className="pa-content">
          <div className="pa-content-heading">
            <div><div className="pa-eyebrow">PLATFORM ADMINISTRATION</div><h1>{current.title}</h1></div>
          </div>
          {children}
        </main>

        {isLogoutConfirmationOpen && (
          <div className="pa-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeLogoutConfirmation()}>
            <section className="pa-modal pa-logout-confirm" role="alertdialog" aria-modal="true" aria-labelledby="pa-logout-title" onKeyDown={handleLogoutDialogKeyDown}>
              <div className="pa-modal-heading">
                <div>
                  <div className="pa-eyebrow">PLATFORM ADMINISTRATION</div>
                  <h2 id="pa-logout-title">Sign out?</h2>
                </div>
                <button type="button" className="pa-icon-button" onClick={closeLogoutConfirmation} aria-label="Close sign out confirmation"><X size={17} /></button>
              </div>
              <div className="pa-modal-actions">
                <button ref={cancelLogoutButtonRef} type="button" className="pa-button pa-button--secondary" onClick={closeLogoutConfirmation} autoFocus>Cancel</button>
                <button type="button" className="pa-button pa-button--primary" onClick={onLogout}>Sign out</button>
              </div>
            </section>
          </div>
        )}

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
