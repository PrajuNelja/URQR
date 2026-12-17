import { useQuery } from "@tanstack/react-query";
import { Activity, Building2, ClipboardList, ShoppingBag, Star, Table2, Wifi } from "lucide-react";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import { ErrorPanel, LoadingPanel, StatCard, StatusPill } from "./PlatformAdminPrimitives";
import { formatNumber } from "./PlatformAdminFormatters";
import type { PlatformAdminSection } from "../Config/platformAdminNavigation";

export function PlatformAdminOverview({ onNavigate }: { onNavigate: (section: PlatformAdminSection) => void }) {
  const overview = useQuery({ queryKey: ["platform-admin", "overview"], queryFn: platformAdminApi.overview, refetchInterval: 60_000 });
  const telemetry = useQuery({ queryKey: ["platform-admin", "telemetry"], queryFn: platformAdminApi.telemetry, refetchInterval: 30_000 });
  const hotels = useQuery({ queryKey: ["platform-admin", "hotels", { page: 0, size: 5 }], queryFn: () => platformAdminApi.hotels({ page: 0, size: 5 }) });
  const feedback = useQuery({ queryKey: ["platform-admin", "feedback"], queryFn: () => platformAdminApi.feedback(), refetchInterval: 300_000 });

  if (overview.isLoading || telemetry.isLoading) return <LoadingPanel label="Loading platform overview…" />;
  if (overview.isError) return <ErrorPanel message={getPlatformApiError(overview.error)} onRetry={() => void overview.refetch()} />;
  if (telemetry.isError) return <ErrorPanel message={getPlatformApiError(telemetry.error)} onRetry={() => void telemetry.refetch()} />;
  if (!overview.data || !telemetry.data) return <LoadingPanel label="Waiting for platform data…" />;

  const data = overview.data;
  const health = telemetry.data;
  return (
    <div className="pa-stack">
      <div className="pa-stat-grid">
        <StatCard label="Orders processed" value={formatNumber(data.orderCount)} caption="All hotels" icon={<ShoppingBag size={18} />} />
        <StatCard label="Gross sales" value={formatNumber(data.grossSales)} caption="Reported across the platform" icon={<Activity size={18} />} tone="green" />
        <StatCard label="Active tables" value={formatNumber(data.activeTables)} caption={`${health.hotelsOnline} hotels online`} icon={<Table2 size={18} />} tone="amber" />
        <StatCard label="Online bridges" value={formatNumber(data.onlineBridges)} caption={`${health.bridgesOffline} currently offline`} icon={<Wifi size={18} />} tone={health.bridgesOffline > 0 ? "red" : "blue"} />
      </div>

      <div className="pa-dashboard-grid">
        <section className="pa-panel">
          <div className="pa-panel-heading">
            <div><h2>Hotel portfolio</h2><p>Recently provisioned properties</p></div>
            <button className="pa-button pa-button--quiet" onClick={() => onNavigate("hotels")}>View all hotels <span aria-hidden="true">→</span></button>
          </div>
          {hotels.isLoading ? <LoadingPanel label="Loading hotels…" /> : hotels.isError ? <ErrorPanel message={getPlatformApiError(hotels.error)} onRetry={() => void hotels.refetch()} /> : !hotels.data ? <LoadingPanel label="Waiting for hotel data…" /> : hotels.data.content.length === 0 ? <div className="pa-inline-empty">No hotels yet. Add your first property from Hotels.</div> : (
            <div className="pa-table-wrap">
              <table className="pa-table">
                <thead><tr><th>HOTEL</th><th>STATUS</th><th>ACTIVE TABLES</th><th>TODAY’S ORDERS</th></tr></thead>
                <tbody>{hotels.data.content.map((hotel) => (
                  <tr key={hotel.hotelId} onClick={() => onNavigate("hotels")} className="pa-clickable-row">
                    <td><strong>{hotel.name}</strong><small>{hotel.hotelId} · {hotel.timezone}</small></td>
                    <td><StatusPill status={hotel.status} /></td>
                    <td>{formatNumber(hotel.activeTableCount)}</td>
                    <td>{formatNumber(hotel.todayOrderCount)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>

        <section className="pa-panel pa-health-panel">
          <div className="pa-panel-heading"><div><h2>Live health</h2><p>Outbox and connection state</p></div><span className="pa-health-icon"><Activity size={18} /></span></div>
          <div className="pa-health-row"><span><span className="pa-health-dot pa-health-dot--blue" /> Pending outbox</span><strong>{formatNumber(health.pendingOutbox)}</strong></div>
          <div className="pa-health-row"><span><span className="pa-health-dot pa-health-dot--red" /> Failed events</span><strong>{formatNumber(health.failedOutbox)}</strong></div>
          <div className="pa-health-row"><span><span className="pa-health-dot pa-health-dot--red" /> Dead-letter events</span><strong>{formatNumber(health.deadLetterOutbox)}</strong></div>
          <div className="pa-health-row"><span><span className="pa-health-dot pa-health-dot--green" /> Bridges online</span><strong>{formatNumber(health.bridgesOnline)}</strong></div>
          <button className="pa-button pa-button--secondary pa-full-button" onClick={() => onNavigate("operations")}>Open operations <span aria-hidden="true">→</span></button>
        </section>
      </div>

      <div className="pa-dashboard-grid pa-dashboard-grid--lower">
        <section className="pa-panel pa-overview-summary">
          <div className="pa-panel-heading"><div><h2>Platform activity</h2><p>Use audit history to inspect changes and actors.</p></div><ClipboardList size={19} className="pa-muted-icon" /></div>
          <div className="pa-summary-link" role="button" tabIndex={0} onClick={() => onNavigate("audit")} onKeyDown={(event) => event.key === "Enter" && onNavigate("audit")}>
            <span className="pa-summary-icon"><ClipboardList size={18} /></span>
            <span><strong>Audit log</strong><small>Filter hotel, action, entity, and date range</small></span><span className="pa-summary-arrow">→</span>
          </div>
          <div className="pa-summary-link" role="button" tabIndex={0} onClick={() => onNavigate("groups")} onKeyDown={(event) => event.key === "Enter" && onNavigate("groups")}>
            <span className="pa-summary-icon"><Building2 size={18} /></span>
            <span><strong>Hotel groups</strong><small>Manage group status and hotel links</small></span><span className="pa-summary-arrow">→</span>
          </div>
        </section>
        <section className="pa-panel pa-feedback-panel">
          <div className="pa-panel-heading"><div><h2>Guest feedback</h2><p>Feedback across all hotels</p></div><span className="pa-feedback-icon"><Star size={18} /></span></div>
          {feedback.isLoading ? <LoadingPanel label="Loading feedback…" /> : feedback.isError ? <div className="pa-inline-empty">Feedback summary is currently unavailable.</div> : !feedback.data ? <LoadingPanel label="Waiting for feedback data…" /> : (
            <div className="pa-feedback-summary"><strong>{feedback.data.averageRating.toFixed(1)}<span>/5</span></strong><div><span className="pa-stars">★★★★★</span><small>{formatNumber(feedback.data.totalFeedback)} guest responses</small></div></div>
          )}
        </section>
      </div>
    </div>
  );
}
