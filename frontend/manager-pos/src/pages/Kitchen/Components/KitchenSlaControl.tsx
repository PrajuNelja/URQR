import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../../components/ui/dialog";
import { apiClient } from "../../../lib/apiClient";
import { useAuthStore } from "../../../lib/authStore";

interface Policy {
  warningSeconds: number;
  overdueSeconds: number;
  startEvent: "ITEM_QUEUED" | "COURSE_FIRED";
  completionState: "READY" | "SERVED";
}

const field = "w-full rounded-xl border border-[#E4D8C3] px-3 py-2 text-sm";
const endpoint = "/kitchen/sla-policy";

export function KitchenSlaControl({ station, onSaved }: { station: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const tenant = useAuthStore(state => state.tenantId);
  const policy = useQuery({
    queryKey: ["kitchen-sla", tenant, station],
    queryFn: async ({ signal }) => (await apiClient.get<Policy>(endpoint, { params: { stationCode: station }, signal })).data,
    enabled: open,
  });
  const save = useMutation({
    mutationFn: (values: Policy) => apiClient.put(endpoint, { ...values, stationCode: station }),
    onSuccess: () => {
      void policy.refetch();
      onSaved();
      setOpen(false);
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!policy.data || save.isPending) return;
    const form = new FormData(event.currentTarget);
    save.mutate({
      warningSeconds: Number(form.get("warning")),
      overdueSeconds: Number(form.get("overdue")),
      startEvent: policy.data.startEvent,
      completionState: form.get("stop") === "SERVED" ? "SERVED" : "READY",
    });
  };
  return (
    <>
      <button type="button" className="mr-2 rounded-xl border border-[#E4D8C3] px-3 py-2 text-sm font-semibold"
        onClick={() => { save.reset(); setOpen(true); }}>Kitchen timers</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm bg-[#FFFDF9] text-[#3B2A1E] dark:bg-[#251D17] dark:text-[#F5EEE0]">
          <DialogHeader>
            <DialogTitle>Kitchen timers</DialogTitle>
            <DialogDescription>{station === "ALL" ? "All stations" : station.replaceAll("_", " ")} · Time from release to the kitchen</DialogDescription>
          </DialogHeader>
          {policy.isPending ? <p>Loading timers…</p> : policy.isError ? <p role="alert">Could not load timers.</p> : (
            <form onSubmit={submit} className="grid gap-3 text-sm" key={policy.dataUpdatedAt}>
              <label>Warning after (seconds)
                <input className={field} name="warning" type="number" min={30} max={86400} required defaultValue={policy.data.warningSeconds} />
              </label>
              <label>Overdue after (seconds)
                <input className={field} name="overdue" type="number" min={31} max={172800} required defaultValue={policy.data.overdueSeconds} />
              </label>
              <label>Stop timer at
                <select className={field} name="stop" defaultValue={policy.data.completionState}>
                  <option value="READY">Ready</option>
                  <option value="SERVED">Served</option>
                </select>
              </label>
              {save.isError && <p role="alert">Could not save. Check that the overdue time comes after the warning.</p>}
              <button type="submit" className="rounded-xl bg-[#8A5634] px-3 py-2 font-bold text-white" disabled={save.isPending}>Save timers</button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
