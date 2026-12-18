import { useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Armchair, ArrowLeft, Building2, ClipboardList, Search, ShoppingBag, Wifi } from "lucide-react";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import { EmptyState, ErrorPanel, LoadingPanel, StatCard, StatusPill } from "./PlatformAdminPrimitives";
import { formatDate, formatNumber } from "./platformAdminFormatters";
import type { AuditQuery, PlatformHotelSummary } from "../Types/platformAdmin.types";
import type { PlatformAdminSection } from "../Config/platformAdminNavigation";

function formatHotelSales(amount: number, currencyCode: string): string {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currencyCode,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currencyCode} ${formatNumber(amount)}`;
  }
}

export function PlatformAdminOverview({ onNavigate }: { onNavigate: (section: PlatformAdminSection) => void }) {
  const [selectedHotelId, setSelectedHotelId] = useState("");
  const [hotelSearch, setHotelSearch] = useState("");
  const overview = useQuery({
    queryKey: ["platform-admin", "overview"],
    queryFn: platformAdminApi.overview,
    refetchInterval: 60_000,
  });
  const hotels = useQuery({
    queryKey: ["platform-admin", "hotel-directory"],
    queryFn: platformAdminApi.allHotels,
  });
  const selectedHotel = hotels.data?.find((hotel) => hotel.hotelId === selectedHotelId);
  const hotelAnalytics = useQuery({
    queryKey: ["platform-admin", "hotel-analytics", selectedHotelId],
    queryFn: () => platformAdminApi.hotelAnalytics(selectedHotelId),
    enabled: Boolean(selectedHotelId),
  });

  if (overview.isLoading) return <LoadingPanel label="Loading platform overview..." />;
  if (overview.isError) return <ErrorPanel message={getPlatformApiError(overview.error)} onRetry={() => void overview.refetch()} />;
  if (!overview.data) return <LoadingPanel label="Waiting for platform data..." />;

  if (selectedHotelId) {
    if (hotels.isLoading) return <LoadingPanel label="Loading hotel details..." />;
    if (hotels.isError) return <ErrorPanel message={getPlatformApiError(hotels.error)} onRetry={() => void hotels.refetch()} />;
    if (!selectedHotel) return <EmptyState title="Hotel not found" />;

    return (
      <div className="pa-stack pa-stack--hotel-detail">
        <div className="pa-hotel-detail-page-heading">
          <button className="pa-button pa-button--secondary" aria-label="Back to hotels" title="Back to hotels" onClick={() => setSelectedHotelId("")}><ArrowLeft size={16} /></button>
          <span className="pa-hotel-icon"><Building2 size={19} /></span>
          <div className="pa-hotel-detail-page-copy">
            <div className="pa-eyebrow">HOTEL PERFORMANCE</div>
            <h2>{selectedHotel.name}</h2>
          </div>
          <StatusPill status={selectedHotel.status} />
        </div>

        <section className="pa-panel">
          <div className="pa-panel-heading"><div><h2>Performance</h2></div></div>
          {hotelAnalytics.isLoading ? <LoadingPanel label="Loading hotel performance..." /> : hotelAnalytics.isError ? <ErrorPanel message={getPlatformApiError(hotelAnalytics.error)} onRetry={() => void hotelAnalytics.refetch()} /> : !hotelAnalytics.data ? <LoadingPanel label="Waiting for hotel performance..." /> : (
            <div className="pa-hotel-insights-grid">
              <article className="pa-hotel-insight"><span>Paid sales to date</span><strong>{formatHotelSales(hotelAnalytics.data.grossSales, hotelAnalytics.data.currencyCode)}</strong></article>
              <article className="pa-hotel-insight"><span>Paid orders</span><strong>{formatNumber(hotelAnalytics.data.orderCount)}</strong></article>
              <article className="pa-hotel-insight"><span>Active chairs</span><strong>{formatNumber(hotelAnalytics.data.activeChairs)}</strong></article>
              <article className="pa-hotel-insight"><span>Total chairs</span><strong>{formatNumber(hotelAnalytics.data.totalChairs)}</strong></article>
            </div>
          )}
        </section>

        <HotelAuditPanel hotelId={selectedHotelId} />
      </div>
    );
  }

  const data = overview.data;
  const filteredHotels = (hotels.data ?? []).filter((hotel) => {
    const query = hotelSearch.trim().toLowerCase();
    return !query || hotel.name.toLowerCase().includes(query);
  });

  const openHotel = (event: KeyboardEvent<HTMLTableRowElement>, hotelId: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelectedHotelId(hotelId);
    }
  };

  return (
    <div className="pa-stack">
      <div className="pa-stat-grid">
        <StatCard label="Orders processed" value={formatNumber(data.orderCount)} icon={<ShoppingBag size={18} />} />
        <StatCard label="Gross sales" value={formatNumber(data.grossSales)} icon={<Activity size={18} />} tone="green" />
        <StatCard label="Active chairs" value={formatNumber(data.activeChairs)} icon={<Armchair size={18} />} tone="amber" />
        <StatCard label="Total chairs" value={formatNumber(data.totalChairs)} icon={<Armchair size={18} />} tone="blue" />
        <StatCard label="Online bridges" value={formatNumber(data.onlineBridges)} icon={<Wifi size={18} />} tone="blue" />
      </div>

      <section className="pa-panel pa-overview-hotels-panel">
        <div className="pa-panel-heading">
          <div><h2>All hotels</h2></div>
          <div className="pa-overview-hotels-actions">
            <span className="pa-count-chip">{hotels.data ? `${formatNumber(hotels.data.length)} hotels` : "Hotels"}</span>
            <button className="pa-button pa-button--quiet" onClick={() => onNavigate("audit")}><ClipboardList size={15} /> Platform audit</button>
          </div>
        </div>
        <div className="pa-inline-toolbar pa-overview-hotel-toolbar">
          <label className="pa-search-field"><Search size={16} /><input value={hotelSearch} onChange={(event) => setHotelSearch(event.target.value)} placeholder="Search by hotel name" aria-label="Search hotels" /></label>
        </div>
        {hotels.isLoading ? <LoadingPanel label="Loading hotels..." /> : hotels.isError ? <ErrorPanel message={getPlatformApiError(hotels.error)} onRetry={() => void hotels.refetch()} /> : !hotels.data ? <LoadingPanel label="Waiting for hotel data..." /> : hotels.data.length === 0 ? <EmptyState title="No hotels yet" /> : filteredHotels.length === 0 ? <EmptyState title="No matching hotels" /> : (
          <div className="pa-table-wrap">
            <table className="pa-table pa-overview-hotel-table">
              <thead><tr><th>HOTEL</th><th>STATUS</th><th>CURRENCY</th><th>ACTIVE CHAIRS</th><th>ORDERS TODAY</th></tr></thead>
              <tbody>{filteredHotels.map((hotel: PlatformHotelSummary) => (
                <tr key={hotel.hotelId} className="pa-clickable-row" onClick={() => setSelectedHotelId(hotel.hotelId)} onKeyDown={(event) => openHotel(event, hotel.hotelId)} tabIndex={0} role="button" aria-label={`View performance and audit history for ${hotel.name}`}>
                  <td><div className="pa-hotel-name"><span className="pa-hotel-icon"><Building2 size={17} /></span><span><strong>{hotel.name}</strong></span></div></td>
                  <td><StatusPill status={hotel.status} /></td>
                  <td>{hotel.currencyCode}</td>
                  <td>{formatNumber(hotel.activeChairCount)}</td>
                  <td>{formatNumber(hotel.todayOrderCount)}</td>
                </tr>
              ))}</tbody>
            </table>
            <div className="pa-mobile-hotel-list">{filteredHotels.map((hotel) => (
              <button key={hotel.hotelId} className="pa-mobile-hotel-card" onClick={() => setSelectedHotelId(hotel.hotelId)}>
                <span className="pa-hotel-icon"><Building2 size={17} /></span>
                <span className="pa-mobile-hotel-copy"><strong>{hotel.name}</strong><small>{hotel.currencyCode}</small><small>{formatNumber(hotel.activeChairCount)} active chairs · {formatNumber(hotel.todayOrderCount)} orders today</small></span>
                <StatusPill status={hotel.status} />
              </button>
            ))}</div>
          </div>
        )}
      </section>
    </div>
  );
}

function HotelAuditPanel({ hotelId }: { hotelId: string }) {
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filters, setFilters] = useState<AuditQuery>({ hotelId, page: 0, size: 20 });
  const audit = useQuery({
    queryKey: ["platform-admin", "hotel-audit", hotelId, filters],
    queryFn: () => platformAdminApi.audit(filters),
  });

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters({
      hotelId,
      action: action.trim() || undefined,
      entityType: entityType.trim() || undefined,
      from: from ? `${from}T00:00:00Z` : undefined,
      to: to ? `${to}T23:59:59Z` : undefined,
      page: 0,
      size: 20,
    });
  }

  function resetFilters() {
    setAction("");
    setEntityType("");
    setFrom("");
    setTo("");
    setFilters({ hotelId, page: 0, size: 20 });
  }

  return (
    <section className="pa-panel">
      <div className="pa-panel-heading"><div><h2>Hotel audit history</h2></div><span className="pa-count-chip">{audit.data ? `Page ${audit.data.number + 1}` : "Audit"}</span></div>
      <form className="pa-audit-filters pa-hotel-audit-filters" onSubmit={applyFilters}>
        <label className="pa-field"><span>Action</span><input value={action} onChange={(event) => setAction(event.target.value)} placeholder="Any action" /></label>
        <label className="pa-field"><span>Entity type</span><input value={entityType} onChange={(event) => setEntityType(event.target.value)} placeholder="Any entity" /></label>
        <label className="pa-field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="pa-field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} min={from || undefined} /></label>
        <div className="pa-audit-filter-actions"><button className="pa-button pa-button--primary"><Search size={15} /> Apply</button><button type="button" className="pa-button pa-button--secondary" onClick={resetFilters}>Reset</button></div>
      </form>
      {audit.isLoading ? <LoadingPanel label="Loading hotel audit records..." /> : audit.isError ? <ErrorPanel message={getPlatformApiError(audit.error)} onRetry={() => void audit.refetch()} /> : !audit.data ? <LoadingPanel label="Waiting for hotel audit data..." /> : audit.data.content.length === 0 ? <EmptyState title="No audit records found" /> : (
        <div className="pa-table-wrap"><table className="pa-table pa-audit-table"><thead><tr><th>EVENT</th><th>ENTITY</th><th>CHANGE</th><th>ACTOR</th><th>WHEN</th></tr></thead><tbody>{audit.data.content.map((record) => (
          <tr key={record.id}><td><strong>{record.action}</strong><small>{record.id}</small></td><td><strong>{record.entity}</strong>{record.entity.toLowerCase() === "hotel" ? null : <small>{record.entityId}</small>}</td><td><span className="pa-audit-change">{record.oldValue ?? "—"}<span aria-hidden="true">→</span>{record.newValue ?? "—"}</span></td><td>{record.userId ?? "System"}</td><td>{formatDate(record.createdAt)}</td></tr>
        ))}</tbody></table></div>
      )}
      {audit.data && audit.data.totalPages > 1 && <div className="pa-pagination"><span>{formatNumber(audit.data.totalElements)} records · Page {audit.data.number + 1} of {audit.data.totalPages}</span><div><button className="pa-button pa-button--quiet" disabled={audit.data.first} onClick={() => setFilters((value) => ({ ...value, page: Math.max(0, (value.page ?? 0) - 1) }))}>Previous</button><button className="pa-button pa-button--quiet" disabled={audit.data.last} onClick={() => setFilters((value) => ({ ...value, page: (value.page ?? 0) + 1 }))}>Next</button></div></div>}
    </section>
  );
}
