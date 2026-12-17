import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, Radio, RotateCw, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import { EmptyState, ErrorPanel, LoadingPanel, StatCard, StatusPill } from "./PlatformAdminPrimitives";
import { formatDate, formatNumber } from "./platformAdminFormatters";

export function PlatformAdminOperations() {
  const [eventId, setEventId] = useState("");
  const [notice, setNotice] = useState("");
  const client = useQueryClient();
  const telemetry = useQuery({ queryKey: ["platform-admin", "telemetry"], queryFn: platformAdminApi.telemetry, refetchInterval: 30_000 });
  const devices = useQuery({ queryKey: ["platform-admin", "devices"], queryFn: platformAdminApi.devices, refetchInterval: 30_000 });
  const retry = useMutation({ mutationFn: platformAdminApi.retryOutbox, onSuccess: (result) => {
    setNotice(`Event ${result.eventId} was returned to ${result.state}.`);
    setEventId("");
    void client.invalidateQueries({ queryKey: ["platform-admin", "telemetry"] });
    window.setTimeout(() => setNotice(""), 6000);
  } });

  function retryEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId.trim())) retry.mutate(eventId.trim());
  }

  return (
    <div className="pa-stack">
      <div className="pa-inline-toolbar pa-inline-toolbar--between"><div className="pa-live-status"><span className="pa-live-dot" /> Refreshes automatically every 30 seconds</div><button className="pa-button pa-button--secondary" onClick={() => { void telemetry.refetch(); void devices.refetch(); }}><RotateCw size={16} /> Refresh now</button></div>
      {telemetry.isLoading ? <LoadingPanel label="Loading operations health…" /> : telemetry.isError ? <ErrorPanel message={getPlatformApiError(telemetry.error)} onRetry={() => void telemetry.refetch()} /> : !telemetry.data ? <LoadingPanel label="Waiting for telemetry data…" /> : (
        <div className="pa-stat-grid">
          <StatCard label="Pending events" value={formatNumber(telemetry.data.pendingOutbox)} caption="Waiting for delivery" icon={<Activity size={18} />} />
          <StatCard label="Failed events" value={formatNumber(telemetry.data.failedOutbox)} caption="Delivery attempts failed" icon={<RefreshCw size={18} />} tone={telemetry.data.failedOutbox ? "red" : "green"} />
          <StatCard label="Dead-letter events" value={formatNumber(telemetry.data.deadLetterOutbox)} caption="Eligible events can be retried" icon={<RotateCw size={18} />} tone={telemetry.data.deadLetterOutbox ? "amber" : "green"} />
          <StatCard label="Hotels online" value={formatNumber(telemetry.data.hotelsOnline)} caption={`${formatNumber(telemetry.data.bridgesOnline)} bridges online`} icon={<Building2 size={18} />} tone="green" />
        </div>
      )}

      <div className="pa-operations-grid">
        <section className="pa-panel">
          <div className="pa-panel-heading"><div><h2>Device connections</h2><p>Latest heartbeat details across hotels</p></div><span className="pa-panel-icon"><Radio size={18} /></span></div>
          {devices.isLoading ? <LoadingPanel label="Loading devices…" /> : devices.isError ? <ErrorPanel message={getPlatformApiError(devices.error)} onRetry={() => void devices.refetch()} /> : !devices.data ? <LoadingPanel label="Waiting for device data…" /> : devices.data.length === 0 ? <EmptyState title="No device heartbeats" detail="Devices will appear after they report their first heartbeat." /> : (
            <div className="pa-table-wrap"><table className="pa-table pa-device-table"><thead><tr><th>DEVICE</th><th>HOTEL</th><th>CONNECTION</th><th>VERSION</th><th>LAST SEEN</th></tr></thead><tbody>{devices.data.map((device) => (
              <tr key={device.id}><td><span className="pa-device-type">{device.bridgeOnline ? <Wifi size={15} /> : <WifiOff size={15} />}<span><strong>{device.label || device.deviceType}</strong><small>{device.deviceType}</small></span></span></td><td>{device.hotelId}</td><td><StatusPill status={device.bridgeOnline ? "ONLINE" : "OFFLINE"} /></td><td>{device.appVersion ?? "—"}</td><td>{formatDate(device.lastSeenAt)}</td></tr>
            ))}</tbody></table></div>
          )}
        </section>

        <section className="pa-panel pa-retry-panel">
          <div className="pa-panel-heading"><div><h2>Retry a dead-letter event</h2><p>Only events currently in DEAD state can be retried.</p></div><span className="pa-retry-icon"><RotateCw size={18} /></span></div>
          <form className="pa-stack" onSubmit={retryEvent}>
            <label className="pa-field"><span>Outbox event ID</span><input value={eventId} onChange={(event) => setEventId(event.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" required /></label>
            <small className="pa-muted-copy">The backend exposes a retry action by ID. It does not currently provide an outbox event list, so enter the UUID from your operational logs.</small>
            {retry.isError && <div className="pa-form-error" role="alert">{getPlatformApiError(retry.error)}</div>}
            {notice && <div className="pa-success-banner"><Activity size={16} />{notice}</div>}
            <button className="pa-button pa-button--primary" disabled={retry.isPending || !telemetry.data?.deadLetterOutbox}>{retry.isPending ? "Retrying…" : "Retry event"}</button>
            {!telemetry.isLoading && telemetry.data?.deadLetterOutbox === 0 && <div className="pa-inline-empty">There are no dead-letter events to retry.</div>}
          </form>
        </section>
      </div>

      {telemetry.data && <section className="pa-panel"><div className="pa-panel-heading"><div><h2>Hotel connection summary</h2><p>Online and offline device totals reported by telemetry.</p></div></div>{telemetry.data.hotelDevices.length === 0 ? <EmptyState title="No hotel connection data" detail="Telemetry will list properties after devices connect." /> : <div className="pa-hotel-device-grid">{telemetry.data.hotelDevices.map((hotel) => <article className="pa-hotel-device-card" key={hotel.hotelId}><div><strong>{hotel.hotelId}</strong><span><StatusPill status={hotel.offlineDevices ? "DEGRADED" : "ONLINE"} /></span></div><div className="pa-device-counts"><span><Wifi size={15} /> {formatNumber(hotel.onlineDevices)} online</span><span><WifiOff size={15} /> {formatNumber(hotel.offlineDevices)} offline</span></div></article>)}</div>}</section>}
    </div>
  );
}
