import { useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, ChevronLeft, ChevronRight, CirclePlus, Search, ShieldCheck, UserPlus, X } from "lucide-react";
import type { CreateHotelRequest, CreateHotelStaffRequest, PlatformHotelStatus, PlatformHotelSummary } from "../Types/platformAdmin.types";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import { ErrorPanel, EmptyState, LoadingPanel, StatusPill } from "./PlatformAdminPrimitives";
import { formatDate, formatNumber } from "./platformAdminFormatters";

const initialHotelForm: CreateHotelRequest = { name: "", code: "", timezone: "Asia/Kolkata", currency: "INR", managerUsername: "", managerPassword: "" };

export function PlatformAdminHotels() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | "ACTIVE" | "INACTIVE">("");
  const [page, setPage] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedHotel, setSelectedHotel] = useState<PlatformHotelSummary | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["platform-admin", "hotels", { search, status, page, size: 10 }], queryFn: () => platformAdminApi.hotels({ search, status, page, size: 10 }) });

  const created = useMutation({
    mutationFn: platformAdminApi.createHotel,
    onSuccess: (result) => {
      setShowCreate(false);
      setPage(0);
      setNotice(`Hotel ${result.hotelId} was created. The initial Manager account is ready.`);
      void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotels"] });
      window.setTimeout(() => setNotice(""), 6000);
    },
  });

  const activeCount = useMemo(() => list.data?.content.filter((hotel) => hotel.status === "ACTIVE").length ?? 0, [list.data]);

  return (
    <div className="pa-stack">
      <div className="pa-inline-toolbar">
        <div className="pa-search-field"><Search size={17} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search by hotel name or code" aria-label="Search hotels" /></div>
        <select className="pa-select" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(0); }} aria-label="Filter hotel status">
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
        </select>
        <button className="pa-button pa-button--primary" onClick={() => setShowCreate(true)}><CirclePlus size={17} /> Add hotel</button>
      </div>
      {notice && <div className="pa-success-banner"><ShieldCheck size={17} />{notice}</div>}
      <div className={`pa-hotels-layout ${selectedHotel ? "pa-hotels-layout--detail" : ""}`}>
        <section className="pa-panel pa-hotels-panel">
          <div className="pa-panel-heading">
            <div><h2>Hotel portfolio</h2><p>{list.data ? `${formatNumber(list.data.totalElements)} properties · ${activeCount} shown active` : "Search and manage platform properties"}</p></div>
            <span className="pa-count-chip">{list.data?.totalElements ?? "—"} total</span>
          </div>
          {list.isLoading ? <LoadingPanel label="Loading hotels…" /> : list.isError ? <ErrorPanel message={getPlatformApiError(list.error)} onRetry={() => void list.refetch()} /> : !list.data ? <LoadingPanel label="Waiting for hotel data…" /> : list.data.content.length === 0 ? <EmptyState title="No hotels found" detail={search || status ? "Try changing your search or status filter." : "Create the first hotel to start your portfolio."} /> : (
            <div className="pa-table-wrap">
              <table className="pa-table pa-hotel-table">
                <thead><tr><th>PROPERTY</th><th>STATUS</th><th>TABLES</th><th>ORDERS TODAY</th><th>CREATED</th></tr></thead>
                <tbody>{list.data.content.map((hotel) => (
                  <tr key={hotel.hotelId} className={`pa-clickable-row ${selectedHotel?.hotelId === hotel.hotelId ? "is-selected" : ""}`} onClick={() => setSelectedHotel(hotel)}>
                    <td><div className="pa-hotel-name"><span className="pa-hotel-icon"><Building2 size={17} /></span><span><strong>{hotel.name}</strong><small>{hotel.hotelId} · {hotel.currencyCode}</small></span></div></td>
                    <td><StatusPill status={hotel.status} /></td><td>{formatNumber(hotel.activeTableCount)}</td><td>{formatNumber(hotel.todayOrderCount)}</td><td>{formatDate(hotel.createdAt)}</td>
                  </tr>
                ))}</tbody>
              </table>
              <div className="pa-mobile-hotel-list">{list.data.content.map((hotel) => (
                <button key={hotel.hotelId} className={`pa-mobile-hotel-card ${selectedHotel?.hotelId === hotel.hotelId ? "is-selected" : ""}`} onClick={() => setSelectedHotel(hotel)}>
                  <span className="pa-hotel-icon"><Building2 size={17} /></span><span className="pa-mobile-hotel-copy"><strong>{hotel.name}</strong><small>{hotel.hotelId} · {hotel.currencyCode}</small><small>{formatNumber(hotel.activeTableCount)} tables · {formatNumber(hotel.todayOrderCount)} orders today</small></span><StatusPill status={hotel.status} />
                </button>
              ))}</div>
            </div>
          )}
          {list.data && list.data.totalPages > 1 && <div className="pa-pagination"><span>Page {list.data.number + 1} of {list.data.totalPages}</span><div><button className="pa-icon-button" disabled={page <= 0} onClick={() => setPage((value) => Math.max(0, value - 1))} aria-label="Previous page"><ChevronLeft size={17} /></button><button className="pa-icon-button" disabled={list.data.last} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight size={17} /></button></div></div>}
        </section>

        {selectedHotel && <HotelDetail hotel={selectedHotel} onClose={() => setSelectedHotel(null)} onUpdated={(updated) => {
          setSelectedHotel((current) => current ? { ...current, status: updated.status } : current);
          void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotels"] });
        }} />}
      </div>

      {showCreate && <CreateHotelDialog onClose={() => setShowCreate(false)} onSubmit={(request) => created.mutate(request)} busy={created.isPending} error={created.isError ? getPlatformApiError(created.error) : ""} />}
    </div>
  );
}

function CreateHotelDialog({ onClose, onSubmit, busy, error }: { onClose: () => void; onSubmit: (request: CreateHotelRequest) => void; busy: boolean; error: string }) {
  const [form, setForm] = useState(initialHotelForm);
  const [formError, setFormError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = form.code.trim();
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(code)) {
      setFormError("Use 3–64 letters, numbers, underscores, or hyphens for the hotel code.");
      return;
    }
    if (new TextEncoder().encode(form.managerPassword).length < 8 || new TextEncoder().encode(form.managerPassword).length > 72) {
      setFormError("The initial Manager password must be 8–72 UTF-8 bytes.");
      return;
    }
    setFormError("");
    onSubmit({ ...form, code, name: form.name.trim(), managerUsername: form.managerUsername.trim() });
  }
  const set = (key: keyof CreateHotelRequest) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return (
    <div className="pa-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pa-modal" role="dialog" aria-modal="true" aria-labelledby="pa-create-hotel-title">
        <div className="pa-modal-heading"><div><div className="pa-eyebrow">PROPERTY SETUP</div><h2 id="pa-create-hotel-title">Add a hotel</h2><p>Create the property and its initial Manager account.</p></div><button className="pa-icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <form onSubmit={submit} className="pa-form-grid">
          <label className="pa-field pa-field--wide"><span>Hotel name</span><input value={form.name} onChange={set("name")} required maxLength={120} placeholder="Grand Horizon Hotel" /></label>
          <label className="pa-field"><span>Hotel code</span><input value={form.code} onChange={set("code")} required maxLength={64} placeholder="GRAND01" /><small>Unique identifier used across the platform.</small></label>
          <label className="pa-field"><span>Timezone</span><input value={form.timezone} onChange={set("timezone")} required placeholder="Asia/Kolkata" /></label>
          <label className="pa-field"><span>Currency</span><input value={form.currency} onChange={set("currency")} required minLength={3} maxLength={3} placeholder="INR" /></label>
          <div className="pa-form-section pa-field--wide"><span>Initial Manager account</span></div>
          <label className="pa-field pa-field--wide"><span>Manager email / username</span><input type="email" autoComplete="off" value={form.managerUsername} onChange={set("managerUsername")} required placeholder="manager@hotel.example" /></label>
          <label className="pa-field pa-field--wide"><span>Temporary password</span><input type="password" autoComplete="new-password" value={form.managerPassword} onChange={set("managerPassword")} required minLength={8} maxLength={72} placeholder="At least 8 characters" /></label>
          {(formError || error) && <div className="pa-form-error pa-field--wide" role="alert">{formError || error}</div>}
          <div className="pa-modal-actions pa-field--wide"><button type="button" className="pa-button pa-button--quiet" onClick={onClose}>Cancel</button><button className="pa-button pa-button--primary" disabled={busy}>{busy ? "Creating…" : "Create hotel"}</button></div>
        </form>
      </section>
    </div>
  );
}

function HotelDetail({ hotel, onClose, onUpdated }: { hotel: PlatformHotelSummary; onClose: () => void; onUpdated: (hotel: { status: PlatformHotelStatus }) => void }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<"MANAGER" | "CASHIER">("CASHIER");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const status = useMutation({
    mutationFn: (active: boolean) => platformAdminApi.hotelStatus(hotel.hotelId, active),
    onSuccess: (result) => { onUpdated(result); void queryClient.invalidateQueries({ queryKey: ["platform-admin", "overview"] }); },
  });
  const createUser = useMutation({
    mutationFn: (request: CreateHotelStaffRequest) => platformAdminApi.createHotelStaff(hotel.hotelId, request),
    onSuccess: (result) => { setNotice(`${result.role} account created for ${result.username}.`); setUsername(""); setPassword(""); setFormError(""); window.setTimeout(() => setNotice(""), 5000); },
  });
  function submitStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (new TextEncoder().encode(password).length < 12 || new TextEncoder().encode(password).length > 72) {
      setFormError("Staff passwords must be 12–72 UTF-8 bytes.");
      return;
    }
    setFormError("");
    createUser.mutate({ username: username.trim(), password, role });
  }
  return (
    <aside className="pa-hotel-detail pa-panel">
      <div className="pa-detail-heading"><span className="pa-hotel-icon"><Building2 size={18} /></span><button className="pa-icon-button" onClick={onClose} aria-label="Close hotel details"><X size={18} /></button></div>
      <div className="pa-detail-title"><div><div className="pa-eyebrow">HOTEL PROFILE</div><h2>{hotel.name}</h2><p>{hotel.hotelId}</p></div><StatusPill status={hotel.status} /></div>
      <div className="pa-detail-facts"><div><span>Currency</span><strong>{hotel.currencyCode}</strong></div><div><span>Timezone</span><strong>{hotel.timezone}</strong></div><div><span>Active tables</span><strong>{formatNumber(hotel.activeTableCount)}</strong></div><div><span>Orders today</span><strong>{formatNumber(hotel.todayOrderCount)}</strong></div></div>
      <div className="pa-detail-section"><div className="pa-section-title"><h3>Property access</h3></div><p className="pa-muted-copy">{hotel.status === "ACTIVE" ? "Staff can sign in and use this property." : "Access is suspended and hotel tokens have been revoked."}</p><button className={`pa-button ${hotel.status === "ACTIVE" ? "pa-button--danger-quiet" : "pa-button--secondary"}`} disabled={status.isPending} onClick={() => status.mutate(hotel.status !== "ACTIVE")}>{status.isPending ? "Updating…" : hotel.status === "ACTIVE" ? "Deactivate hotel" : "Reactivate hotel"}</button>{status.isError && <div className="pa-form-error">{getPlatformApiError(status.error)}</div>}</div>
      {hotel.status === "ACTIVE" && <div className="pa-detail-section"><div className="pa-section-title"><h3>Create staff account</h3><UserPlus size={16} /></div><form className="pa-stack pa-staff-form" onSubmit={submitStaff}>
        <label className="pa-field"><span>Role</span><select value={role} onChange={(event) => setRole(event.target.value as typeof role)}><option value="CASHIER">Cashier</option><option value="MANAGER">Manager</option></select></label>
        <label className="pa-field"><span>Email / username</span><input type="email" value={username} onChange={(event) => setUsername(event.target.value)} required placeholder="staff@hotel.example" /></label>
        <label className="pa-field"><span>Temporary password</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={12} maxLength={72} placeholder="At least 12 characters" /></label>
        {formError && <div className="pa-form-error" role="alert">{formError}</div>}{createUser.isError && <div className="pa-form-error" role="alert">{getPlatformApiError(createUser.error)}</div>}{notice && <div className="pa-success-banner"><ShieldCheck size={16} />{notice}</div>}
        <button className="pa-button pa-button--primary" disabled={createUser.isPending}>{createUser.isPending ? "Creating…" : "Create account"}</button>
      </form></div>}
    </aside>
  );
}
