import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

import { useAuthStore } from "../../lib/authStore";
import { getTables } from "../../lib/tablesApi";
import { useFloorRealtime } from "../Waiter/Hooks/useFloorRealtime";
import { useLiveTables } from "../Waiter/Hooks/useLiveTables";

export default function TablesPage() {
  const tenantId = useAuthStore((state) => state.tenantId);
  const realtime = useFloorRealtime();
  const tablesQuery = useQuery({
    queryKey: ["pos", "tables", tenantId ?? "anonymous"],
    enabled: Boolean(tenantId),
    queryFn: ({ signal }) => getTables(signal),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const liveQuery = useLiveTables(realtime.status);
  const liveByTableCode = new Map(
    (liveQuery.data ?? []).map((table) => [table.tableCode, table]),
  );

  return (
    <div className="min-h-full bg-bg px-4 py-5 text-text sm:px-6 sm:py-7">
      <div className="mx-auto max-w-7xl">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl">Tables</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Dining table setup and current floor activity.
            </p>
          </div>
          <span className="text-xs font-medium text-text-secondary" aria-live="polite">
            {realtime.isConnected ? "Live updates on" : "Refreshing while offline"}
          </span>
        </div>

        {tablesQuery.isPending ? (
          <div role="status" aria-busy="true" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="h-32 animate-pulse rounded-2xl border border-border bg-surface" />
            ))}
          </div>
        ) : tablesQuery.isError ? (
          <section className="rounded-2xl border border-border bg-surface p-5" role="alert">
            <h2 className="font-semibold">Tables could not be loaded</h2>
            <p className="mt-1 text-sm text-text-secondary">Check the connection and try again.</p>
            <button
              type="button"
              onClick={() => void tablesQuery.refetch()}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RefreshCw size={16} aria-hidden="true" /> Retry
            </button>
          </section>
        ) : tablesQuery.data.length === 0 ? (
          <section className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center sm:p-12">
            <h2 className="font-semibold">No dining tables yet</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Create tables from the Tables control on the dashboard.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tablesQuery.data.map((table) => {
              const liveTable = liveByTableCode.get(table.tableCode);
              const state = liveTable?.kitchenStatus ?? liveTable?.orderStatus ?? liveTable?.status;
              return (
                <article
                  key={table.id}
                  className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                        Table {table.tableCode}
                      </p>
                      <h2 className="mt-1 truncate text-lg font-bold">{table.label}</h2>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-alt px-3 py-1 text-xs font-semibold text-text">
                      {state ?? (table.active ? "Active" : "Disabled")}
                    </span>
                  </div>
                  {liveQuery.isError ? (
                    <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">
                      Live order status is unavailable.
                    </p>
                  ) : liveTable?.orderNumber ? (
                    <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">
                      Active order <span className="font-semibold text-text">#{liveTable.orderNumber}</span>
                    </p>
                  ) : (
                    <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">
                      {table.active ? "No active order details" : "Table is disabled"}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
