import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Building2, RefreshCw, ShieldCheck } from "lucide-react";
import {
  activatePropertySaasPlanForTesting,
  fetchPropertySaasBilling,
  formatAdminApiError,
  listPropertySaasPlans,
} from "../lib/adminApi";
import { useAdminAuthStore } from "../stores/adminAuthStore";

type Interval = "MONTHLY" | "ANNUAL";

function money(paise: number | null | undefined): string {
  if (paise == null) return "Not available";
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function SaasBillingPage() {
  const isPropertyAdmin = useAdminAuthStore((state) => state.isPropertyAdmin());
  const queryClient = useQueryClient();
  const [selectedPlan, setSelectedPlan] = useState("");
  const [interval, setInterval] = useState<Interval>("MONTHLY");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const billingQuery = useQuery({
    queryKey: ["admin", "property-admin", "saas-billing"],
    enabled: isPropertyAdmin,
    queryFn: fetchPropertySaasBilling,
    refetchInterval: 30_000,
  });
  const plansQuery = useQuery({
    queryKey: ["admin", "property-admin", "saas-plans"],
    enabled: isPropertyAdmin,
    queryFn: listPropertySaasPlans,
  });

  const plans = plansQuery.data ?? [];
  const current = billingQuery.data?.subscription ?? null;
  const manualActivationEnabled = plans.some((plan) => plan.manualPlanActivationEnabled);
  const hasAnnualPlans = plans.some((plan) => plan.annualPricePaise != null);
  const activePlan = useMemo(
    () => plans.find((plan) => plan.planCode === (selectedPlan || current?.planCode)) ?? plans[0],
    [plans, selectedPlan, current?.planCode],
  );
  const selectedIntervalHasPrice = interval === "MONTHLY"
    ? activePlan?.monthlyPricePaise != null
    : activePlan?.annualPricePaise != null;

  useEffect(() => {
    if (!selectedPlan && current?.planCode) setSelectedPlan(current.planCode);
  }, [current?.planCode, selectedPlan]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "property-admin", "saas-billing"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "property-admin", "saas-plans"] }),
    ]);
  };

  const activateMutation = useMutation({
    mutationFn: () => {
      if (!activePlan) throw new Error("Select a published plan first.");
      return activatePropertySaasPlanForTesting({
        password,
        planCode: activePlan.planCode,
        billingInterval: interval,
      });
    },
    onSuccess: async (result) => {
      setError(null);
      setNotice(`${result.planName} is active for your property group. Testing activation did not collect payment.`);
      setPassword("");
      setSelectedPlan(result.planCode);
      await invalidate();
    },
    onError: (cause) => {
      setNotice(null);
      setError(formatAdminApiError(cause));
    },
  });

  if (!isPropertyAdmin) {
    return <AccessCard text="Plan selection is available to the Property Owner account for this hotel group." />;
  }

  if (billingQuery.isLoading || plansQuery.isLoading) {
    return <div className="mx-auto max-w-6xl rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-8 text-sm text-(--urqr-text-secondary)">Loading group plan details…</div>;
  }

  if (billingQuery.error || plansQuery.error) {
    return (
      <div className="mx-auto max-w-6xl rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-6">
        <p role="alert" className="text-sm font-semibold text-(--urqr-error)">{formatAdminApiError(billingQuery.error ?? plansQuery.error)}</p>
        <button className="mt-4 inline-flex items-center gap-2 rounded-lg bg-(--urqr-primary) px-4 py-2 text-sm font-semibold text-white" onClick={() => { void billingQuery.refetch(); void plansQuery.refetch(); }}><RefreshCw className="h-4 w-4" />Retry</button>
      </div>
    );
  }

  const data = billingQuery.data;
  if (!data) return null;

  return (
    <main data-testid="saas-billing-page" className="mx-auto flex max-w-6xl flex-col gap-5 pb-10">
      <header className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-5 sm:p-7">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-(--urqr-primary)">Property group plan</p>
        <h1 className="mt-1 text-2xl font-bold">Choose a plan</h1>
        <p className="mt-1 text-sm text-(--urqr-text-secondary)">{data.groupName} · plan limits apply across your hotel group.</p>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">{notice}</p>}

      <section className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Available plans</h2>
            <p className="mt-1 text-sm text-(--urqr-text-secondary)">Chair quota is per hotel outlet. Existing chairs and open sessions are preserved when a plan changes.</p>
          </div>
          {hasAnnualPlans && (
            <div aria-label="Billing interval" className="inline-flex rounded-lg bg-(--urqr-surface-alt) p-1">
              {(["MONTHLY", "ANNUAL"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={interval === value} onClick={() => setInterval(value)} className={`rounded-md px-3 py-2 text-xs font-bold ${interval === value ? "bg-(--urqr-primary) text-white" : "text-(--urqr-text-secondary)"}`}>
                  {value === "MONTHLY" ? "Monthly" : "Annual"}
                </button>
              ))}
            </div>
          )}
        </div>

        {plans.length === 0 ? (
          <p className="mt-5 rounded-lg bg-(--urqr-surface-alt) p-4 text-sm">There are no published plans yet. The platform administrator must publish a plan first.</p>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {plans.map((plan) => {
              const price = interval === "MONTHLY" ? plan.monthlyPricePaise : plan.annualPricePaise;
              const selected = (selectedPlan || current?.planCode) === plan.planCode;
              return (
                <button key={plan.planCode} type="button" onClick={() => setSelectedPlan(plan.planCode)} className={`rounded-xl border p-4 text-left transition ${selected ? "border-(--urqr-primary) bg-(--urqr-surface-alt) ring-1 ring-(--urqr-primary)" : "border-(--urqr-border) hover:border-(--urqr-primary)"}`}>
                  <div className="flex items-center justify-between"><span className="font-bold">{plan.displayName}</span>{selected && <BadgeCheck className="h-5 w-5 text-(--urqr-primary)" />}</div>
                  <div className="mt-3 text-lg font-bold">{money(price)} <span className="text-xs font-medium text-(--urqr-text-muted)">/{interval === "MONTHLY" ? "month" : "year"}</span></div>
                  <p className="mt-2 text-xs leading-5 text-(--urqr-text-secondary)">{plan.description}</p>
                  <div className="mt-3 space-y-1 text-xs text-(--urqr-text-secondary)">
                    <p>{plan.maxHotels == null ? "Unlimited hotels" : `${plan.maxHotels} hotel${plan.maxHotels === 1 ? "" : "s"}`}</p>
                    <p>{plan.maxActiveChairsPerHotel == null ? "Unlimited chairs per hotel" : `${plan.maxActiveChairsPerHotel} chairs per hotel base quota`}</p>
                    <p>{plan.maxManagersPerHotel == null ? "Unlimited managers per hotel" : `${plan.maxManagersPerHotel} active managers per hotel`}</p>
                    <p>{plan.maxStaffPerHotel == null ? "Unlimited staff per hotel" : `${plan.maxStaffPerHotel} active staff per hotel, excluding managers`}</p>
                    <p>{plan.trialDays ? `${plan.trialDays}-day trial available` : "No trial"}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Testing activation applies the selected plan and its limits immediately. The displayed price is for reference; no payment is collected.
        </p>

        {current && (
          <div className="mt-4 rounded-xl border border-(--urqr-border) p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>Current plan</strong><span className="rounded-full bg-(--urqr-surface-alt) px-3 py-1 text-xs font-bold">{current.status.replaceAll("_", " ")}</span></div>
            <p className="mt-2">{current.planName} · {current.billingInterval.toLowerCase()} · {money(current.baseAmountPaise)}</p>
            {current.pendingPlanCode && <p className="mt-1 text-xs text-(--urqr-text-muted)">Pending plan change: {current.pendingPlanCode} ({current.pendingInterval?.toLowerCase() ?? ""})</p>}
          </div>
        )}

        <label className="mt-4 block text-xs font-semibold">Confirm with property owner password
          <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-(--urqr-border-strong) bg-white px-3 text-sm" />
        </label>
        <button
          disabled={!manualActivationEnabled || !activePlan || !selectedIntervalHasPrice || !password || activateMutation.isPending}
          onClick={() => activateMutation.mutate()}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-(--urqr-primary) px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4" />{activateMutation.isPending ? "Applying plan…" : "Apply plan for testing"}
        </button>
        {!manualActivationEnabled && <p className="mt-2 text-xs text-(--urqr-text-muted)">Plan activation is not enabled in this environment.</p>}
      </section>

      <section className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-5 sm:p-6">
        <div className="flex items-center gap-2"><Building2 className="h-5 w-5 text-(--urqr-primary)" /><h2 className="text-lg font-bold">Usage and allowances by hotel</h2></div>
        <p className="mt-1 text-sm text-(--urqr-text-secondary)">Chair, manager, and other staff allowances apply independently to each hotel. Staff limits count active accounts; Managers are counted separately. Lowering a plan keeps existing accounts active, but blocks new accounts, role changes into an over-limit category, or reactivation until usage is within the allowance. Over-limit chairs are soft-locked for new sessions.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead><tr className="border-b border-(--urqr-border) text-xs uppercase tracking-wide text-(--urqr-text-muted)"><th className="pb-2">Hotel</th><th className="pb-2">Active chairs</th><th className="pb-2">Chair allowance</th><th className="pb-2">Soft-locked</th><th className="pb-2">Managers / limit</th><th className="pb-2">Staff / limit</th><th className="pb-2">Multiplier</th></tr></thead>
            <tbody>{data.hotelQuotas.map((hotel) => <tr key={hotel.hotelId} className="border-b border-(--urqr-border)"><td className="py-3 font-semibold">{hotel.hotelName}<span className="ml-2 text-xs font-normal text-(--urqr-text-muted)">{hotel.hotelStatus}</span></td><td className="py-3 tabular-nums">{hotel.activeChairs}</td><td className="py-3 tabular-nums">{hotel.chairAllowance ?? "Unlimited"}</td><td className="py-3 tabular-nums">{hotel.softLockedChairs}</td><td className="py-3 tabular-nums">{hotel.activeManagers} / {hotel.managerAllowance ?? "Unlimited"}</td><td className="py-3 tabular-nums">{hotel.activeStaff} / {hotel.staffAllowance ?? "Unlimited"}</td><td className="py-3 tabular-nums">{hotel.quotaMultiplier.toFixed(2)}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function AccessCard({ text }: { text: string }) {
  return <div className="mx-auto max-w-5xl rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-6"><p className="text-sm text-(--urqr-text-secondary)">{text}</p></div>;
}
