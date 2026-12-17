import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Link2, Plus, Unlink } from "lucide-react";
import { platformAdminApi, getPlatformApiError } from "../Services/platformAdminApi";
import { EmptyState, ErrorPanel, LoadingPanel, StatusPill } from "./PlatformAdminPrimitives";
import { formatNumber } from "./PlatformAdminFormatters";

export function PlatformAdminGroups() {
  const [newName, setNewName] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("");
  const [selectedHotel, setSelectedHotel] = useState("");
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const groups = useQuery({ queryKey: ["platform-admin", "groups"], queryFn: () => platformAdminApi.groups() });
  const hotels = useQuery({ queryKey: ["platform-admin", "hotels", { page: 0, size: 100 }], queryFn: () => platformAdminApi.hotels({ page: 0, size: 100 }) });
  const selectedGroupId = groups.data?.some((group) => group.id === selectedGroup)
    ? selectedGroup
    : groups.data?.[0]?.id ?? "";

  const groupHotels = useQuery({
    queryKey: ["platform-admin", "group-hotels", selectedGroupId],
    queryFn: () => platformAdminApi.groupHotels(selectedGroupId),
    enabled: Boolean(selectedGroupId),
  });
  const selectedGroupData = useMemo(() => groups.data?.find((group) => group.id === selectedGroupId), [groups.data, selectedGroupId]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["platform-admin", "groups"] });
    void queryClient.invalidateQueries({ queryKey: ["platform-admin", "hotels"] });
    void queryClient.invalidateQueries({ queryKey: ["platform-admin", "group-hotels"] });
  };
  const create = useMutation({ mutationFn: platformAdminApi.createGroup, onSuccess: (group) => { setNewName(""); setSelectedGroup(group.id); setNotice(`Group "${group.name}" created.`); refresh(); } });
  const toggle = useMutation({ mutationFn: ({ groupId, status }: { groupId: string; status: "ACTIVE" | "SUSPENDED" }) => platformAdminApi.updateGroupStatus(groupId, status), onSuccess: refresh });
  const link = useMutation({ mutationFn: () => platformAdminApi.linkHotel(selectedGroupId, selectedHotel), onSuccess: (result) => { setNotice(`Hotel ${result.hotelId} linked to ${selectedGroupData?.name ?? "the group"}.`); setSelectedHotel(""); refresh(); } });
  const unlink = useMutation({
    mutationFn: ({ groupId, hotelId }: { groupId: string; hotelId: string }) => platformAdminApi.unlinkHotel(groupId, hotelId),
    onSuccess: (_result, variables) => { setNotice(`Hotel ${variables.hotelId} removed from ${selectedGroupData?.name ?? "the group"}.`); refresh(); },
  });

  function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newName.trim()) create.mutate(newName.trim());
  }

  const operationError = create.isError ? create.error : toggle.isError ? toggle.error : link.isError ? link.error : unlink.isError ? unlink.error : null;
  const busy = create.isPending || toggle.isPending || link.isPending || unlink.isPending;

  return (
    <div className="pa-stack">
      {operationError && <ErrorPanel message={getPlatformApiError(operationError)} />}
      {notice && <div className="pa-success-banner"><Building2 size={17} />{notice}</div>}
      <div className="pa-groups-grid">
        <section className="pa-panel">
          <div className="pa-panel-heading"><div><h2>Create a group</h2><p>Groups help organize a hotel portfolio.</p></div><span className="pa-panel-icon"><Plus size={17} /></span></div>
          <form className="pa-group-create" onSubmit={createGroup}><label className="pa-field"><span>Group name</span><input value={newName} onChange={(event) => setNewName(event.target.value)} required maxLength={120} placeholder="West Region" /></label><button className="pa-button pa-button--primary" disabled={busy}><Plus size={16} /> Create group</button></form>
        </section>
        <section className="pa-panel pa-group-link-panel">
          <div className="pa-panel-heading"><div><h2>Link a hotel</h2><p>Add an ungrouped hotel to a group.</p></div><span className="pa-panel-icon"><Link2 size={17} /></span></div>
          {groups.isLoading || hotels.isLoading ? <LoadingPanel label="Loading groups and hotels..." /> : groups.isError ? <ErrorPanel message={getPlatformApiError(groups.error)} onRetry={() => void groups.refetch()} /> : hotels.isError ? <ErrorPanel message={getPlatformApiError(hotels.error)} onRetry={() => void hotels.refetch()} /> : !groups.data || !hotels.data ? <LoadingPanel label="Waiting for groups and hotel data..." /> : (
            <div className="pa-stack">
              <div className="pa-form-grid pa-form-grid--two">
                <label className="pa-field"><span>Group</span><select value={selectedGroupId} onChange={(event) => setSelectedGroup(event.target.value)}><option value="">Choose a group</option>{groups.data.map((group) => <option key={group.id} value={group.id}>{group.name} · {group.status}</option>)}</select></label>
                <label className="pa-field"><span>Hotel</span><select value={selectedHotel} onChange={(event) => setSelectedHotel(event.target.value)}><option value="">Choose a hotel</option>{hotels.data.content.map((hotel) => <option key={hotel.hotelId} value={hotel.hotelId}>{hotel.name} · {hotel.hotelId}</option>)}</select></label>
              </div>
              <div className="pa-inline-actions"><button className="pa-button pa-button--primary" disabled={!selectedGroupId || !selectedHotel || busy} onClick={() => link.mutate()}><Link2 size={16} /> Link hotel</button></div>
              <small className="pa-muted-copy">Hotels already assigned to a group can be reviewed and removed in the group membership list below.</small>
            </div>
          )}
        </section>
      </div>

      <section className="pa-panel">
        <div className="pa-panel-heading"><div><h2>Groups</h2><p>{groups.data ? `${formatNumber(groups.data.length)} groups across your portfolio` : "Hotel groups and status"}</p></div><span className="pa-count-chip">{groups.data?.length ?? "—"} groups</span></div>
        {groups.isLoading ? <LoadingPanel label="Loading groups..." /> : groups.isError ? <ErrorPanel message={getPlatformApiError(groups.error)} onRetry={() => void groups.refetch()} /> : !groups.data ? <LoadingPanel label="Waiting for group data..." /> : groups.data.length === 0 ? <EmptyState title="No groups yet" detail="Create a group to organize hotels by region or ownership." /> : (
          <div className="pa-group-list">{groups.data.map((group) => (
            <article className={`pa-group-row ${group.id === selectedGroupId ? "is-selected" : ""}`} key={group.id}>
              <span className="pa-group-row__icon"><Building2 size={18} /></span>
              <div className="pa-group-row__copy"><strong>{group.name}</strong><small>{group.id} · {formatNumber(group.hotelCount)} hotels</small></div>
              <StatusPill status={group.status} />
              <button className="pa-button pa-button--secondary" aria-pressed={group.id === selectedGroupId} onClick={() => setSelectedGroup(group.id)}>View hotels</button>
              <button className={`pa-button ${group.status === "ACTIVE" ? "pa-button--danger-quiet" : "pa-button--secondary"}`} disabled={busy} onClick={() => toggle.mutate({ groupId: group.id, status: group.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" })}>{group.status === "ACTIVE" ? "Suspend" : "Activate"}</button>
            </article>
          ))}</div>
        )}
      </section>

      {selectedGroupData && <section className="pa-panel">
        <div className="pa-panel-heading"><div><h2>Hotels in {selectedGroupData.name}</h2><p>Current members of this group.</p></div><span className="pa-count-chip">{groupHotels.data?.length ?? selectedGroupData.hotelCount} hotels</span></div>
        {groupHotels.isLoading ? <LoadingPanel label="Loading group hotels..." /> : groupHotels.isError ? <ErrorPanel message={getPlatformApiError(groupHotels.error)} onRetry={() => void groupHotels.refetch()} /> : !groupHotels.data ? <LoadingPanel label="Waiting for group hotel data..." /> : groupHotels.data.length === 0 ? <EmptyState title="No hotels in this group" detail="Link an ungrouped hotel above to add the first member." /> : (
          <div className="pa-group-list">{groupHotels.data.map((hotel) => (
            <article className="pa-group-row pa-group-hotel-row" key={hotel.hotelId}>
              <span className="pa-group-row__icon"><Building2 size={18} /></span>
              <div className="pa-group-row__copy"><strong>{hotel.name}</strong><small>{hotel.hotelId} · {hotel.currencyCode} · {hotel.timezone}</small></div>
              <StatusPill status={hotel.status} />
              <button className="pa-button pa-button--danger-quiet" disabled={busy} onClick={() => unlink.mutate({ groupId: selectedGroupId, hotelId: hotel.hotelId })}><Unlink size={15} /> Remove</button>
            </article>
          ))}</div>
        )}
      </section>}
    </div>
  );
}
