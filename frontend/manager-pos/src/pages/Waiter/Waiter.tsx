import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { LogOut, RefreshCw, UtensilsCrossed } from "lucide-react";

import { CentrifugoStatusPill } from "../../components/Header/CentrifugoStatusPill";
import { NetworkStatusPill } from "../../components/Header/NetworkStatusPill";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { useAuthStore } from "../../lib/authStore";
import { teardownCentrifugoSession } from "../../lib/centrifugo/centrifugoClient";
import { useFloorRealtime } from "./Hooks/useFloorRealtime";
import { useLiveTables } from "./Hooks/useLiveTables";

export default function Waiter() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const user = useAuthStore((state) => state.user);
  const realtime = useFloorRealtime();
  const tablesQuery = useLiveTables(realtime.status);
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false);

  const handleLogout = () => {
    teardownCentrifugoSession();
    clearAuth();
    queryClient.clear();
    void navigate({ to: "/login", replace: true });
  };

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 px-4 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-on-primary">
              <UtensilsCrossed size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold uppercase tracking-[0.14em] text-text-secondary">
                URQR Service
              </p>
              <h1 className="truncate text-lg font-bold leading-tight sm:text-xl">
                Waiter Floor
              </h1>
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            {user?.name && (
              <span className="mr-auto hidden max-w-40 truncate text-sm font-medium text-text-secondary md:block sm:mr-1">
                {user.name}
              </span>
            )}
            <NetworkStatusPill />
            <CentrifugoStatusPill />
            <button
              type="button"
              aria-label="Logout"
              onClick={() => setLogoutConfirmationOpen(true)}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-text transition-colors hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <LogOut size={16} aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-7">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold sm:text-2xl">Live tables</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Current table and order activity for your hotel.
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
          <section className="rounded-2xl border border-border bg-surface p-5 sm:p-7" role="alert">
            <h3 className="font-semibold">Floor data is unavailable</h3>
            <p className="mt-1 max-w-2xl text-sm text-text-secondary">
              The live table list could not be loaded. Check the connection and try again.
            </p>
            <button
              type="button"
              onClick={() => void tablesQuery.refetch()}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RefreshCw size={16} aria-hidden="true" />
              Retry
            </button>
          </section>
        ) : tablesQuery.data.length === 0 ? (
          <section className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center sm:p-12">
            <h3 className="font-semibold">No tables to show</h3>
            <p className="mt-1 text-sm text-text-secondary">
              Ask a manager to set up dining tables for this hotel.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tablesQuery.data.map((table) => {
              const state = table.kitchenStatus ?? table.orderStatus ?? table.status ?? "Active";
              return (
                <article
                  key={table.id}
                  className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5"
                  data-testid={`waiter-table-${table.id}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                        Table {table.tableCode}
                      </p>
                      <h3 className="mt-1 truncate text-lg font-bold">{table.label}</h3>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-alt px-3 py-1 text-xs font-semibold text-text">
                      {state}
                    </span>
                  </div>
                  {table.orderNumber ? (
                    <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">
                      Active order <span className="font-semibold text-text">#{table.orderNumber}</span>
                    </p>
                  ) : (
                    <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">
                      No active order details
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      <AlertDialog open={logoutConfirmationOpen} onOpenChange={setLogoutConfirmationOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>Log out of URQR?</AlertDialogTitle>
          <AlertDialogDescription>
            You will need to sign in again to return to the waiter floor.
          </AlertDialogDescription>
          <div className="mt-2 flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleLogout}>Log Out</AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
