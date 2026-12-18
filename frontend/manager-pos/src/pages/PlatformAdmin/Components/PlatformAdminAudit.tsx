import { useState } from "react";
import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal } from "lucide-react";
import type { AuditQuery } from "../Types/platformAdmin.types";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import { EmptyState, ErrorPanel, LoadingPanel } from "./PlatformAdminPrimitives";
import { formatDate, formatNumber } from "./platformAdminFormatters";

export function PlatformAdminAudit() {
  const [hotelId, setHotelId] = useState("");
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filters, setFilters] = useState<AuditQuery>({ page: 0, size: 20 });
  const hotels = useQuery({ queryKey: ["platform-admin", "hotel-directory"], queryFn: platformAdminApi.allHotels });
  const audit = useQuery({ queryKey: ["platform-admin", "audit", filters], queryFn: () => platformAdminApi.audit(filters) });

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters({
      hotelId: hotelId.trim() || undefined,
      action: action.trim() || undefined,
      entityType: entityType.trim() || undefined,
      from: from ? `${from}T00:00:00Z` : undefined,
      to: to ? `${to}T23:59:59Z` : undefined,
      page: 0,
      size: 20,
    });
  }

  return (
    <div className="pa-stack">
      <section className="pa-panel pa-filter-panel">
        <div className="pa-panel-heading"><div><h2>Filter audit records</h2></div><span className="pa-panel-icon"><SlidersHorizontal size={17} /></span></div>
        <form className="pa-audit-filters" onSubmit={applyFilters}>
          <label className="pa-field"><span>Hotel</span><select value={hotelId} onChange={(event) => setHotelId(event.target.value)} aria-label="Filter audit by hotel"><option value="">All hotels</option>{hotels.data?.map((hotel) => <option key={hotel.hotelId} value={hotel.hotelId}>{hotel.name}</option>)}</select></label>
          <label className="pa-field"><span>Action</span><input value={action} onChange={(event) => setAction(event.target.value)} placeholder="e.g. HOTEL_STATUS_CHANGED" /></label>
          <label className="pa-field"><span>Entity type</span><input value={entityType} onChange={(event) => setEntityType(event.target.value)} placeholder="e.g. Hotel" /></label>
          <label className="pa-field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="pa-field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} min={from || undefined} /></label>
          <button className="pa-button pa-button--primary"><Search size={16} /> Apply filters</button>
        </form>
      </section>

      <section className="pa-panel">
        <div className="pa-panel-heading"><div><h2>Platform audit trail</h2></div><span className="pa-count-chip">{audit.data ? `Page ${audit.data.number + 1}` : "—"}</span></div>
        {audit.isLoading ? <LoadingPanel label="Loading audit records…" /> : audit.isError ? <ErrorPanel message={getPlatformApiError(audit.error)} onRetry={() => void audit.refetch()} /> : !audit.data ? <LoadingPanel label="Waiting for audit data…" /> : audit.data.content.length === 0 ? <EmptyState title="No audit records found" /> : (
          <div className="pa-table-wrap"><table className="pa-table pa-audit-table"><thead><tr><th>EVENT</th><th>HOTEL</th><th>ENTITY</th><th>CHANGE</th><th>ACTOR</th><th>WHEN</th></tr></thead><tbody>{audit.data.content.map((record) => (
            <tr key={record.id}><td><strong>{record.action}</strong><small>{record.id}</small></td><td>{record.hotelId ? hotels.data?.find((hotel) => hotel.hotelId === record.hotelId)?.name ?? "Hotel" : "Platform"}</td><td><strong>{record.entity}</strong>{record.entity.toLowerCase() === "hotel" ? null : <small>{record.entityId}</small>}</td><td><span className="pa-audit-change">{record.oldValue ?? "—"}<span aria-hidden="true">→</span>{record.newValue ?? "—"}</span></td><td>{record.userId ?? "System"}</td><td>{formatDate(record.createdAt)}</td></tr>
          ))}</tbody></table></div>
        )}
        {audit.data && audit.data.totalPages > 1 && <div className="pa-pagination"><span>{formatNumber(audit.data.totalElements)} records · Page {audit.data.number + 1} of {audit.data.totalPages}</span><div><button className="pa-button pa-button--quiet" disabled={audit.data.first} onClick={() => setFilters((value) => ({ ...value, page: Math.max(0, (value.page ?? 0) - 1) }))}>Previous</button><button className="pa-button pa-button--quiet" disabled={audit.data.last} onClick={() => setFilters((value) => ({ ...value, page: (value.page ?? 0) + 1 }))}>Next</button></div></div>}
      </section>
    </div>
  );
}
