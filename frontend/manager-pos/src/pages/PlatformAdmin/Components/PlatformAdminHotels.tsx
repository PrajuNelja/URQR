import { useRef, useState } from "react";
import type { ChangeEvent, FormEvent, KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, BellPlus, Building2, ChevronDown, ChevronLeft, ChevronRight, CirclePlus, Search, ShieldCheck, UserPlus, X } from "lucide-react";
import type { CreateHotelRequest, CreateHotelStaffRequest, PlatformHotelStatus, PlatformHotelSummary, PlatformMessageCategory } from "../Types/platformAdmin.types";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import {
  PASSWORD_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  validateStrongPasswordMessage,
} from "../../Table_Management/Types/staff";
import { ErrorPanel, EmptyState, LoadingPanel, StatusPill } from "./PlatformAdminPrimitives";
import { formatDate, formatNumber } from "./platformAdminFormatters";

const initialHotelForm: CreateHotelRequest = { name: "", code: "", timezone: "Asia/Kolkata", currency: "INR", managerUsername: "", managerPassword: "" };

function toLocalDateTimeInput(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function validUntilFromDuration(amount: number, unit: "DAYS" | "MONTHS"): Date {
  const date = new Date();
  if (unit === "DAYS") {
    date.setDate(date.getDate() + amount);
    return date;
  }
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + amount);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date;
}

export function PlatformAdminHotels() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | "ACTIVE" | "INACTIVE">("");
  const [page, setPage] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [showNotify, setShowNotify] = useState(false);
  const [notifyHotelId, setNotifyHotelId] = useState("");
  const [selectedHotel, setSelectedHotel] = useState<PlatformHotelSummary | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["platform-admin", "hotels", { search, status, page, size: 10 }], queryFn: () => platformAdminApi.hotels({ search, status, page, size: 10 }) });

  const created = useMutation({
    mutationFn: platformAdminApi.createHotel,
    onSuccess: () => {
      setShowCreate(false);
      setPage(0);
      setNotice("Hotel created. The initial Manager account is ready.");
      void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotels"] });
      window.setTimeout(() => setNotice(""), 6000);
    },
  });

  return (
    <div className="pa-stack">
      <div className="pa-inline-toolbar">
        <div className="pa-search-field"><Search size={17} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search by hotel name" aria-label="Search hotels" /></div>
        <select className="pa-select" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(0); }} aria-label="Filter hotel status">
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
        </select>
        <button className="pa-button pa-button--secondary" onClick={() => { setNotifyHotelId(""); setShowNotify(true); }}><BellPlus size={16} /> Notify</button>
        <button className="pa-button pa-button--primary" onClick={() => setShowCreate(true)}><CirclePlus size={17} /> Add hotel</button>
      </div>
      {notice && <div className="pa-success-banner"><ShieldCheck size={17} />{notice}</div>}
      <div className={`pa-hotels-layout ${selectedHotel ? "pa-hotels-layout--detail" : ""}`}>
        <section className="pa-panel pa-hotels-panel">
          <div className="pa-panel-heading">
            <div><h2>Hotel portfolio</h2></div>
            <span className="pa-count-chip">{list.data?.totalElements ?? "—"} total</span>
          </div>
          {list.isLoading ? <LoadingPanel label="Loading hotels…" /> : list.isError ? <ErrorPanel message={getPlatformApiError(list.error)} onRetry={() => void list.refetch()} /> : !list.data ? <LoadingPanel label="Waiting for hotel data…" /> : list.data.content.length === 0 ? <EmptyState title="No hotels found" /> : (
            <div className="pa-table-wrap">
              <table className="pa-table pa-hotel-table">
                <thead><tr><th>PROPERTY</th><th>STATUS</th><th>ACTIVE CHAIRS</th><th>ORDERS TODAY</th><th>CREATED</th></tr></thead>
                <tbody>{list.data.content.map((hotel) => (
                  <tr key={hotel.hotelId} className={`pa-clickable-row ${selectedHotel?.hotelId === hotel.hotelId ? "is-selected" : ""}`} onClick={() => setSelectedHotel(hotel)}>
                    <td><div className="pa-hotel-name"><span className="pa-hotel-icon"><Building2 size={17} /></span><span><strong>{hotel.name}</strong><small>{hotel.currencyCode}</small></span></div></td>
                    <td><StatusPill status={hotel.status} /></td><td>{formatNumber(hotel.activeChairCount)}</td><td>{formatNumber(hotel.todayOrderCount)}</td><td>{formatDate(hotel.createdAt)}</td>
                  </tr>
                ))}</tbody>
              </table>
              <div className="pa-mobile-hotel-list">{list.data.content.map((hotel) => (
                <button key={hotel.hotelId} className={`pa-mobile-hotel-card ${selectedHotel?.hotelId === hotel.hotelId ? "is-selected" : ""}`} onClick={() => setSelectedHotel(hotel)}>
                  <span className="pa-hotel-icon"><Building2 size={17} /></span><span className="pa-mobile-hotel-copy"><strong>{hotel.name}</strong><small>{hotel.currencyCode}</small><small>{formatNumber(hotel.activeChairCount)} active chairs · {formatNumber(hotel.todayOrderCount)} orders today</small></span><StatusPill status={hotel.status} />
                </button>
              ))}</div>
            </div>
          )}
          {list.data && list.data.totalPages > 1 && <div className="pa-pagination"><span>Page {list.data.number + 1} of {list.data.totalPages}</span><div><button className="pa-icon-button" disabled={page <= 0} onClick={() => setPage((value) => Math.max(0, value - 1))} aria-label="Previous page"><ChevronLeft size={17} /></button><button className="pa-icon-button" disabled={list.data.last} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight size={17} /></button></div></div>}
        </section>

        {selectedHotel && <HotelDetail hotel={selectedHotel} onClose={() => setSelectedHotel(null)} onNotify={() => { setNotifyHotelId(selectedHotel.hotelId); setShowNotify(true); }} onUpdated={(updated) => {
          setSelectedHotel((current) => current ? { ...current, status: updated.status } : current);
          void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotels"] });
        }} />}
      </div>

      {showCreate && <CreateHotelDialog onClose={() => setShowCreate(false)} onSubmit={(request) => created.mutate(request)} busy={created.isPending} error={created.isError ? getPlatformApiError(created.error) : ""} />}
      {showNotify && <NotifyHotelsDialog initialHotelId={notifyHotelId} onClose={() => setShowNotify(false)} onSent={(recipientCount) => {
        setShowNotify(false);
        setNotice(`Message sent to ${recipientCount} ${recipientCount === 1 ? "hotel" : "hotels"}.`);
        void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotel-messages"] });
        window.setTimeout(() => setNotice(""), 6000);
      }} />}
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
    const pwError = validateStrongPasswordMessage(form.managerPassword);
    if (pwError) {
      setFormError(pwError);
      return;
    }
    setFormError("");
    onSubmit({ ...form, code, name: form.name.trim(), managerUsername: form.managerUsername.trim() });
  }
  const set = (key: keyof CreateHotelRequest) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return (
    <div className="pa-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pa-modal" role="dialog" aria-modal="true" aria-labelledby="pa-create-hotel-title">
        <div className="pa-modal-heading"><div><div className="pa-eyebrow">PROPERTY SETUP</div><h2 id="pa-create-hotel-title">Add a hotel</h2></div><button className="pa-icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <form onSubmit={submit} autoComplete="off" className="pa-form-grid">
          <label className="pa-field pa-field--wide"><span>Hotel name</span><input value={form.name} onChange={set("name")} required maxLength={120} placeholder="e.g., Grand Horizon Hotel" /></label>
          <label className="pa-field"><span>Hotel code</span><input value={form.code} onChange={set("code")} required maxLength={64} placeholder="e.g., GRAND01" /></label>
          <label className="pa-field"><span>Timezone</span><input value={form.timezone} onChange={set("timezone")} required placeholder="e.g., Asia/Kolkata" /></label>
          <label className="pa-field"><span>Currency</span><input value={form.currency} onChange={set("currency")} required minLength={3} maxLength={3} placeholder="e.g., INR" /></label>
          <div className="pa-form-section pa-field--wide"><span>Initial Manager account</span></div>
          <label className="pa-field pa-field--wide"><span>Manager email / username</span><input type="email" name="manager-email" autoComplete="off" maxLength={USERNAME_MAX_LENGTH} value={form.managerUsername} onChange={set("managerUsername")} required placeholder="Enter manager email (e.g., manager@hotel.example)" /></label>
          <label className="pa-field pa-field--wide"><span>Temporary password</span><input type="password" name="manager-temp-password" autoComplete="new-password" value={form.managerPassword} onChange={set("managerPassword")} required maxLength={PASSWORD_MAX_LENGTH} placeholder="Enter temporary password (9–12 chars, A-Z, a-z, 0-9, symbol)" /></label>
          {(formError || error) && <div className="pa-form-error pa-field--wide" role="alert">{formError || error}</div>}
          <div className="pa-modal-actions pa-field--wide"><button type="button" className="pa-button pa-button--quiet" onClick={onClose}>Cancel</button><button className="pa-button pa-button--primary" disabled={busy}>{busy ? "Creating…" : "Create hotel"}</button></div>
        </form>
      </section>
    </div>
  );
}

function HotelDetail({ hotel, onClose, onNotify, onUpdated }: { hotel: PlatformHotelSummary; onClose: () => void; onNotify: () => void; onUpdated: (hotel: { status: PlatformHotelStatus }) => void }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<"MANAGER" | "CASHIER">("CASHIER");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [renewalNotice, setRenewalNotice] = useState("");
  const [formError, setFormError] = useState("");
  const currentMessages = useQuery({
    queryKey: ["platform-admin", "hotel-messages", hotel.hotelId],
    queryFn: () => platformAdminApi.currentHotelMessages(hotel.hotelId),
  });
  const status = useMutation({
    mutationFn: (active: boolean) => platformAdminApi.hotelStatus(hotel.hotelId, active),
    onSuccess: (result) => { onUpdated(result); void queryClient.invalidateQueries({ queryKey: ["platform-admin", "overview"] }); },
  });
  const renewal = useMutation({
    mutationFn: () => platformAdminApi.confirmHotelRenewal(hotel.hotelId),
    onSuccess: (result) => {
      onUpdated(result);
      setRenewalNotice(`Renewal confirmed. ${result.clearedSubscriptionNotices} subscription notice${result.clearedSubscriptionNotices === 1 ? "" : "s"} cleared.`);
      void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotel-messages", hotel.hotelId] });
      window.setTimeout(() => setRenewalNotice(""), 6000);
    },
  });
  const createUser = useMutation({
    mutationFn: (request: CreateHotelStaffRequest) => platformAdminApi.createHotelStaff(hotel.hotelId, request),
    onSuccess: (result) => { setNotice(`${result.role} account created for ${result.username}.`); setUsername(""); setPassword(""); setFormError(""); window.setTimeout(() => setNotice(""), 5000); },
  });
  function submitStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pwError = validateStrongPasswordMessage(password);
    if (pwError) {
      setFormError(pwError);
      return;
    }
    setFormError("");
    createUser.mutate({ username: username.trim(), password, role });
  }
  return (
    <aside className="pa-hotel-detail pa-panel">
      <div className="pa-detail-heading"><span className="pa-hotel-icon"><Building2 size={18} /></span><div className="pa-inline-actions"><button className="pa-button pa-button--secondary" onClick={onNotify}><BellPlus size={15} /> Notify</button><button className="pa-icon-button" onClick={onClose} aria-label="Close hotel details"><X size={18} /></button></div></div>
      <div className="pa-detail-title"><div><div className="pa-eyebrow">HOTEL PROFILE</div><h2>{hotel.name}</h2></div><StatusPill status={hotel.status} /></div>
      <div className="pa-detail-facts"><div><span>Currency</span><strong>{hotel.currencyCode}</strong></div><div><span>Timezone</span><strong>{hotel.timezone}</strong></div><div><span>Active chairs</span><strong>{formatNumber(hotel.activeChairCount)}</strong></div><div><span>Orders today</span><strong>{formatNumber(hotel.todayOrderCount)}</strong></div></div>
      <div className="pa-detail-section"><div className="pa-section-title"><h3>Property access</h3></div><button className={`pa-button ${hotel.status === "ACTIVE" ? "pa-button--danger-quiet" : "pa-button--secondary"}`} disabled={status.isPending} onClick={() => status.mutate(hotel.status !== "ACTIVE")}>{status.isPending ? "Updating…" : hotel.status === "ACTIVE" ? "Deactivate hotel" : "Reactivate hotel"}</button>{status.isError && <div className="pa-form-error">{getPlatformApiError(status.error)}</div>}</div>
      <div className="pa-detail-section">
        <div className="pa-section-title"><h3>Renewal confirmation</h3><BadgeCheck size={16} /></div>
        
        <button className="pa-button pa-button--primary" disabled={renewal.isPending} onClick={() => renewal.mutate()}>{renewal.isPending ? "Confirming…" : hotel.status === "ACTIVE" ? "Confirm renewal" : "Confirm renewal & reactivate"}</button>
        {renewalNotice && <div className="pa-success-banner"><ShieldCheck size={16} />{renewalNotice}</div>}
        {renewal.isError && <div className="pa-form-error" role="alert">{getPlatformApiError(renewal.error)}</div>}
      </div>
      <div className="pa-detail-section">
        <div className="pa-section-title"><h3>Current notices</h3><BellPlus size={16} /></div>
        {currentMessages.isError && <div className="pa-form-error" role="alert">{getPlatformApiError(currentMessages.error)}</div>}
        {currentMessages.data && currentMessages.data.length > 0 && <div className="pa-admin-notice-list">{currentMessages.data.map((message) => <article className="pa-admin-notice" key={message.messageId}>
          <div className="pa-admin-notice-heading"><strong>{message.subject}</strong><StatusPill status={message.readAt ? "READ" : "UNREAD"} /></div>
          <span className="pa-admin-notice-category">{message.category}</span>
          <p>{message.body}</p>
          {message.renewBy && <small>Renew by: {formatDate(message.renewBy)}</small>}
          <small>Visible until: {formatDate(message.validUntil)}</small>
        </article>)}</div>}
      </div>
      {hotel.status === "ACTIVE" && <div className="pa-detail-section"><div className="pa-section-title"><h3>Create staff account</h3><UserPlus size={16} /></div><form autoComplete="off" className="pa-stack pa-staff-form" onSubmit={submitStaff}>
        <label className="pa-field"><span>Role</span><select value={role} onChange={(event) => setRole(event.target.value as typeof role)}><option value="CASHIER">Cashier</option><option value="MANAGER">Manager</option></select></label>
        <label className="pa-field"><span>Email / username</span><input type="email" name="platform-staff-email" autoComplete="off" maxLength={USERNAME_MAX_LENGTH} value={username} onChange={(event) => setUsername(event.target.value)} required placeholder="Enter staff email (e.g., staff@hotel.example)" /></label>
        <label className="pa-field"><span>Temporary password</span><input type="password" name="platform-staff-password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={PASSWORD_MAX_LENGTH} placeholder="Enter password (9–12 chars, A-Z, a-z, 0-9, symbol)" /></label>
        {formError && <div className="pa-form-error" role="alert">{formError}</div>}{createUser.isError && <div className="pa-form-error" role="alert">{getPlatformApiError(createUser.error)}</div>}{notice && <div className="pa-success-banner"><ShieldCheck size={16} />{notice}</div>}
        <button className="pa-button pa-button--primary" disabled={createUser.isPending}>{createUser.isPending ? "Creating…" : "Create account"}</button>
      </form></div>}
    </aside>
  );
}

function NotifyHotelsDialog({ initialHotelId, onClose, onSent }: { initialHotelId: string; onClose: () => void; onSent: (recipientCount: number) => void }) {
  const [scope, setScope] = useState<"ALL" | "HOTEL">(initialHotelId ? "HOTEL" : "ALL");
  const [hotelId, setHotelId] = useState(initialHotelId);
  const [category, setCategory] = useState<PlatformMessageCategory>("GENERAL");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState(14);
  const [visibilityUnit, setVisibilityUnit] = useState<"DAYS" | "MONTHS">("DAYS");
  const [renewBy, setRenewBy] = useState("");
  const [formError, setFormError] = useState("");
  const hotels = useQuery({ queryKey: ["platform-admin", "hotel-message-targets"], queryFn: platformAdminApi.allHotels });
  const send = useMutation({ mutationFn: platformAdminApi.sendMessage, onSuccess: (result) => onSent(result.recipientCount) });

  function changeCategory(value: PlatformMessageCategory) {
    setCategory(value);
    setFormError("");
    if (value === "SUBSCRIPTION") setScope("HOTEL");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validUntil = validUntilFromDuration(visibility, visibilityUnit);
    const renewByDate = category === "SUBSCRIPTION" ? new Date(renewBy) : undefined;
    if (!Number.isFinite(validUntil.getTime()) || validUntil <= new Date()) {
      setFormError("Choose a valid message visibility duration.");
      return;
    }
    if (category === "SUBSCRIPTION") {
      if (!renewByDate || !Number.isFinite(renewByDate.getTime()) || renewByDate <= new Date()) {
        setFormError("Choose a future renewal / grace deadline.");
        return;
      }
      if (validUntil < renewByDate) {
        setFormError("Keep the reminder visible through the renewal deadline.");
        return;
      }
    }
    setFormError("");
    send.mutate({
      subject: subject.trim(),
      body: body.trim(),
      category,
      sendToAll: scope === "ALL",
      hotelIds: scope === "HOTEL" ? [hotelId] : [],
      validUntil: validUntil.toISOString(),
      ...(renewByDate ? { renewBy: renewByDate.toISOString() } : {}),
    });
  }

  const canSubmit = !send.isPending && !hotels.isLoading && (scope === "ALL" || Boolean(hotelId));
  return (
    <div className="pa-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !send.isPending && onClose()}>
      <section className="pa-modal" role="dialog" aria-modal="true" aria-labelledby="pa-notify-title">
        <div className="pa-modal-heading"><div><div className="pa-eyebrow">HOTEL MESSAGING</div><h2 id="pa-notify-title">Send a hotel notification</h2></div><button className="pa-icon-button" onClick={onClose} aria-label="Close notification form" disabled={send.isPending}><X size={18} /></button></div>
        <form onSubmit={submit} className="pa-form-grid">
          <div className="pa-field"><span id="pa-notify-recipients-label">Recipients</span><PlatformDropdown options={[{ value: "ALL", label: "All hotels", disabled: category === "SUBSCRIPTION" }, { value: "HOTEL", label: "One hotel" }]} value={scope} onChange={(value) => setScope(value as typeof scope)} ariaLabelledby="pa-notify-recipients-label" /></div>
          {scope === "HOTEL" && <div className="pa-field"><span id="pa-notify-hotel-label">Select hotel</span><PlatformDropdown options={(hotels.data ?? []).map((hotel) => ({ value: hotel.hotelId, label: hotel.name }))} value={hotelId} onChange={setHotelId} ariaLabelledby="pa-notify-hotel-label" disabled={hotels.isLoading || hotels.isError} placeholder="Choose a hotel" /></div>}
          {hotels.isError && <div className="pa-form-error pa-field--wide" role="alert">Could not load hotels: {getPlatformApiError(hotels.error)}</div>}
          <div className="pa-field"><span id="pa-notify-category-label">Message type</span><PlatformDropdown options={[{ value: "GENERAL", label: "General" }, { value: "SUBSCRIPTION", label: "Subscription alert" }, { value: "FESTIVAL", label: "Festival" }, { value: "OFFER", label: "Offer" }]} value={category} onChange={(value) => changeCategory(value as PlatformMessageCategory)} ariaLabelledby="pa-notify-category-label" /></div>
          <label className="pa-field"><span>Visible for</span><input type="text" inputMode="numeric" value={visibility === 0 ? "" : String(visibility)} onChange={(event) => { const raw = event.target.value; if (!/^\d{0,3}$/.test(raw)) return; const max = visibilityUnit === "DAYS" ? 365 : 24; if (raw === "") { setVisibility(0); return; } setVisibility(Math.min(max, Number(raw))); }} onBlur={() => setVisibility((cur) => Math.max(1, Math.min(visibilityUnit === "DAYS" ? 365 : 24, cur || 1)))} required /></label>
          <div className="pa-field"><span id="pa-notify-duration-label">Duration unit</span><PlatformDropdown options={[{ value: "DAYS", label: "Days" }, { value: "MONTHS", label: "Months" }]} value={visibilityUnit} onChange={(value) => { const unit = value as typeof visibilityUnit; setVisibilityUnit(unit); setVisibility((current) => Math.min(current, unit === "DAYS" ? 365 : 24)); }} ariaLabelledby="pa-notify-duration-label" /></div>
          
          {category === "SUBSCRIPTION" && <>
            <label className="pa-field pa-field--wide"><span>Renew by / grace deadline</span><input type="datetime-local" value={renewBy} onChange={(event) => setRenewBy(event.target.value)} min={toLocalDateTimeInput(new Date())} required /></label>
            
          </>}
          <label className="pa-field pa-field--wide"><span>Subject</span><input value={subject} onChange={(event) => setSubject(event.target.value)} required maxLength={160} placeholder={category === "SUBSCRIPTION" ? "Your subscription renewal is coming up" : "A message from Nelja Tech"} /></label>
          <label className="pa-field pa-field--wide"><span>Message</span><textarea value={body} onChange={(event) => setBody(event.target.value)} required maxLength={4000} rows={5} placeholder="Write the message that the hotel Manager will see." /></label>
          {(formError || send.isError) && <div className="pa-form-error pa-field--wide" role="alert">{formError || getPlatformApiError(send.error)}</div>}
          <div className="pa-modal-actions pa-field--wide"><button type="button" className="pa-button pa-button--quiet" onClick={onClose} disabled={send.isPending}>Cancel</button><button className="pa-button pa-button--primary" disabled={!canSubmit}>{send.isPending ? "Sending…" : "Send notification"}</button></div>
        </form>
      </section>
    </div>
  );
}

function PlatformDropdown({ options, value, onChange, ariaLabelledby, disabled = false, placeholder }: { options: { value: string; label: string; disabled?: boolean }[]; value: string; onChange: (value: string) => void; ariaLabelledby: string; disabled?: boolean; placeholder?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [opensUp, setOpensUp] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedOption = options.find((option) => option.value === value);
  const optionsId = `${ariaLabelledby}-options`;

  function getAvailableOptions() {
    return Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("[role='option']") ?? [])
      .filter((option) => option.getAttribute("aria-disabled") !== "true");
  }

  function openPicker(focus?: "first" | "last") {
    const triggerRect = triggerRef.current?.getBoundingClientRect();
    const dialogRect = pickerRef.current?.closest(".pa-modal")?.getBoundingClientRect();
    const availableBelow = triggerRect ? (dialogRect?.bottom ?? window.innerHeight) - triggerRect.bottom : 0;
    const availableAbove = triggerRect ? triggerRect.top - (dialogRect?.top ?? 0) : 0;
    const expectedHeight = Math.min(190, options.length * 40);
    setOpensUp(availableBelow < expectedHeight && availableAbove > availableBelow);
    setIsOpen(true);
    if (focus) {
      window.requestAnimationFrame(() => {
        const availableOptions = getAvailableOptions();
        const target = focus === "last" ? availableOptions[availableOptions.length - 1] : availableOptions[0];
        target?.focus();
      });
    }
  }

  function closePicker(returnFocus = false) {
    setIsOpen(false);
    if (returnFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      closePicker();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) openPicker(event.key === "ArrowUp" ? "last" : "first");
      else getAvailableOptions()[0]?.focus();
    }
  }

  function handleOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const allOptions = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("[role='option']") ?? []);
    const availableOptions = getAvailableOptions();
    if (!allOptions.length || !availableOptions.length) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closePicker(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      for (let step = 1; step <= allOptions.length; step += 1) {
        const next = allOptions[(index + direction * step + allOptions.length) % allOptions.length];
        if (next?.getAttribute("aria-disabled") !== "true") {
          next?.focus();
          break;
        }
      }
    }
  }

  return (
    <div
      className={`pa-dropdown-picker ${isOpen ? "is-open" : ""}`}
      ref={pickerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="pa-dropdown-picker__trigger"
        aria-labelledby={ariaLabelledby}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={optionsId}
        disabled={disabled}
        onClick={() => isOpen ? closePicker() : openPicker()}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={selectedOption ? "" : "is-placeholder"}>{selectedOption?.label ?? placeholder ?? "Choose an option"}</span>
        <ChevronDown size={17} aria-hidden="true" />
      </button>
      {isOpen && (
        <div
          ref={listRef}
          id={optionsId}
          className={`pa-dropdown-picker__options ${opensUp ? "opens-up" : ""}`}
          role="listbox"
          aria-labelledby={ariaLabelledby}
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              className="pa-dropdown-picker__option"
              tabIndex={option.disabled ? -1 : 0}
              onClick={() => { if (!option.disabled) { onChange(option.value); closePicker(true); } }}
              onKeyDown={(event) => handleOptionKeyDown(event, index)}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
