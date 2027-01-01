import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, ClipboardList, PackagePlus, RotateCw } from "lucide-react";
import { Button } from "../../../../components/Buttons/Button";
import { useAuthStore } from "../../../../lib/authStore";
import { useNetworkStatus } from "../../Hooks/useNetworkStatus";
import { fetchAllItems } from "../Billing/catalogApi";
import {
  beginOrResumeInventoryAdjustment,
  readPendingInventoryAdjustment,
  resolveInventoryAdjustment,
  type PendingInventoryAdjustment,
} from "./inventoryAdjustmentRetry";
import {
  adjustIngredientStock,
  createIngredient,
  getAddonRecipe,
  getMenuRecipe,
  listIngredients,
  replaceAddonRecipe,
  replaceMenuRecipe,
  type IngredientView,
  type RecipeLine,
} from "./operationsApi";

const INGREDIENTS_KEY = ["manager-inventory", "ingredients"] as const;
const MENU_ITEMS_KEY = ["manager-inventory", "menu-items"] as const;

function apiMessage(error: unknown, fallback: string): string {
  const body = (error as { response?: { data?: { detail?: string; message?: string } } })?.response?.data;
  return body?.detail || body?.message || (error instanceof Error ? error.message : fallback);
}

function recipeUnits(base: string) {
  if (["G", "KG", "MG"].includes(base)) return ["G", "KG", "MG"];
  return base === "L" || base === "ML" ? ["L", "ML"] : [];
}

function quantity(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: 3 }) : "0";
}

export default function InventoryManagementPage() {
  const tenantId = useAuthStore(state => state.tenantId);
  return <InventoryForms key={tenantId} />;
}

function InventoryForms() {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const online = useNetworkStatus();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("g");
  const [openingQuantity, setOpeningQuantity] = useState("0");
  const [adjustments, setAdjustments] = useState<Record<string, { delta: string; reason: string }>>({});
  const [pendingAdjustments, setPendingAdjustments] = useState<Record<string, PendingInventoryAdjustment>>({});
  const [recipeTarget, setRecipeTarget] = useState("");
  const [recipeUnit, setRecipeUnit] = useState<Record<string, string>>({});
  const [recipeChanges, setDraftRecipe] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const ingredientsQuery = useQuery({
    queryKey: [...INGREDIENTS_KEY, tenantId],
    queryFn: listIngredients,
    refetchInterval: online ? 5_000 : false,
    enabled: Boolean(tenantId) && online,
  });
  const itemsQuery = useQuery({
    queryKey: [...MENU_ITEMS_KEY, tenantId],
    queryFn: () => fetchAllItems(),
    enabled: Boolean(tenantId) && online,
  });
  const items = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const targets = useMemo(() => items.flatMap((item) => [
    { value: `item:${item.id}`, label: item.name, item },
    ...(item.addons ?? []).map((addon) => ({ value: `addon:${addon.id}`, label: `${item.name} · ${addon.name}`, item })),
  ]), [items]);
  const selectedTarget = targets.find((target) => target.value === recipeTarget);
  const recipeQuery = useQuery({
    queryKey: ["manager-inventory", tenantId, "recipe", recipeTarget],
    queryFn: () => recipeTarget.startsWith("addon:")
      ? getAddonRecipe(recipeTarget.slice("addon:".length))
      : getMenuRecipe(recipeTarget.slice("item:".length)),
    enabled: Boolean(recipeTarget) && online,
  });

  const draftRecipe: Record<string, string> = {
    ...Object.fromEntries((recipeQuery.data ?? []).map(line => [line.ingredientId, String(line.quantityPerUnit)])),
    ...recipeChanges,
  };

  const refreshInventory = async () => {
    await queryClient.invalidateQueries({ queryKey: INGREDIENTS_KEY });
  };
  const createMutation = useMutation({
    mutationFn: () => createIngredient({ name: name.trim(), baseUnit: unit.trim(), initialQuantity: Number(openingQuantity) }),
    onSuccess: async () => { setName(""); setOpeningQuantity("0"); setNotice("Ingredient created."); setError(""); await refreshInventory(); },
    onError: (failure) => { setError(apiMessage(failure, "Could not create ingredient.")); setNotice(""); },
  });
  const adjustMutation = useMutation({
    mutationFn: (variables: {
      tenantId: string;
      ingredient: IngredientView;
      input: { quantityDelta: number; reason: string };
      idempotencyKey: string;
    }) => adjustIngredientStock(
      variables.ingredient.id,
      variables.input,
      variables.idempotencyKey,
    ),
    onSuccess: async (_data, variables) => {
      resolveInventoryAdjustment(
        window.localStorage,
        variables.tenantId,
        variables.ingredient.id,
        variables.idempotencyKey,
      );
      setPendingAdjustments((current) => {
        const next = { ...current };
        delete next[variables.ingredient.id];
        return next;
      });
      setAdjustments((current) => ({
        ...current,
        [variables.ingredient.id]: { delta: "", reason: "" },
      }));
      setNotice("Stock updated.");
      setError("");
      await refreshInventory();
    },
    onError: (failure, variables) => {
      const responseStatus = (failure as { response?: { status?: number } })?.response?.status;
      if (responseStatus && responseStatus >= 400 && responseStatus < 500) {
        resolveInventoryAdjustment(
          window.localStorage,
          variables.tenantId,
          variables.ingredient.id,
          variables.idempotencyKey,
        );
        setPendingAdjustments((current) => {
          const next = { ...current };
          delete next[variables.ingredient.id];
          return next;
        });
      }
      const uncertain = !responseStatus || responseStatus >= 500;
      setError(uncertain
        ? "Could not confirm the stock adjustment. Retry with the same quantity and reason."
        : apiMessage(failure, "Could not adjust stock."));
      setNotice("");
    },
  });
  const recipeMutation = useMutation({
    mutationFn: () => {
      if (!selectedTarget) throw new Error("Choose a menu item or add-on.");
      const components: RecipeLine[] = Object.entries(draftRecipe)
        .filter(([, value]) => value.trim() !== "")
        .map(([ingredientId, value]) => ({ ingredientId, quantityPerUnit: Number(value), unit: recipeUnit[ingredientId] }));
      if (components.some((line) => !Number.isFinite(line.quantityPerUnit) || line.quantityPerUnit <= 0)) throw new Error("Recipe quantities must be greater than zero.");
      return recipeTarget.startsWith("addon:")
        ? replaceAddonRecipe(recipeTarget.slice("addon:".length), components)
        : replaceMenuRecipe(recipeTarget.slice("item:".length), components);
    },
    onSuccess: async (saved) => {
      setRecipeUnit({});
      setDraftRecipe(Object.fromEntries(saved.map((line) => [line.ingredientId, String(line.quantityPerUnit)])));
      setNotice("Recipe saved. Menu availability will refresh from stock."); setError(""); await queryClient.invalidateQueries({ queryKey: ["manager-inventory", tenantId, "recipe", recipeTarget] }); await queryClient.invalidateQueries({ queryKey: ["manager-inventory", "ingredients"] }); },
    onError: (failure) => { setError(apiMessage(failure, "Could not save recipe.")); setNotice(""); },
  });

  const ingredients = ingredientsQuery.data ?? [];
  const isLoading = ingredientsQuery.isLoading || itemsQuery.isLoading;
  const isBusy = createMutation.isPending || adjustMutation.isPending || recipeMutation.isPending;
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto bg-[#F7F1E5] px-4 py-5 text-[#3B2A1E] dark:bg-[#1D1712] dark:text-[#F5EEE0] sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#8A5634]">Manager workspace</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight">Inventory & recipes</h1><p className="mt-1 max-w-2xl text-sm text-[#78695B] dark:text-[#BFAEA0]">Track ingredient stock and connect recipes to menu items and add-ons.</p></div>
        <Button variant="secondary" leftIcon={<RotateCw size={16} />} onClick={() => { void ingredientsQuery.refetch(); void itemsQuery.refetch(); }} disabled={!online}>Refresh</Button>
      </header>
      {!online && <div role="status" className="rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-4 py-3 text-sm font-semibold text-[#92400E]">Inventory changes need a network connection.</div>}
      {(notice || error) && <div role={error ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${error ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]" : "border-[#CBE3D1] bg-[#EEF7F0] text-[#2A7B46]"}`}>{error || notice}</div>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
        <section className="overflow-hidden rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] shadow-sm dark:border-[#43352A] dark:bg-[#251D17]">
          <div className="flex items-center gap-3 border-b border-[#E4D8C3] px-4 py-4 dark:border-[#43352A]"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5ECE4] text-[#8A5634]"><Boxes size={18} /></span><div><h2 className="font-bold">Ingredients</h2><p className="text-xs text-[#78695B]">Available and reserved quantities</p></div></div>
          <form className="grid gap-2 border-b border-[#EEE5D7] p-4 sm:grid-cols-[1fr_90px_110px_auto] dark:border-[#43352A]" onSubmit={(event) => { event.preventDefault(); setError(""); createMutation.mutate(); }}>
            <label className="sr-only" htmlFor="inventory-ingredient-name">Ingredient name</label><input id="inventory-ingredient-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ingredient name" maxLength={120} className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm outline-none focus:border-[#8A5634] dark:border-[#43352A] dark:bg-[#1D1712]" required />
            <label className="sr-only" htmlFor="inventory-base-unit">Base unit</label><input id="inventory-base-unit" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="Unit" maxLength={16} className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm outline-none focus:border-[#8A5634] dark:border-[#43352A] dark:bg-[#1D1712]" required />
            <label className="sr-only" htmlFor="inventory-opening-quantity">Opening quantity</label><input id="inventory-opening-quantity" type="number" min="0" step="0.001" value={openingQuantity} onChange={(event) => setOpeningQuantity(event.target.value)} aria-label="Opening quantity" className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm outline-none focus:border-[#8A5634] dark:border-[#43352A] dark:bg-[#1D1712]" required />
            <Button type="submit" disabled={!online || !name.trim() || !unit.trim() || createMutation.isPending} leftIcon={<PackagePlus size={15} />}>Add</Button>
          </form>
          {isLoading ? <div className="p-5 text-sm text-[#78695B]">Loading inventory…</div> : ingredients.length === 0 ? <div className="p-6 text-sm text-[#78695B]">No ingredients yet. Add one above to start tracking stock.</div> : <div className="divide-y divide-[#EEE5D7] dark:divide-[#43352A]">{ingredients.map((ingredient) => {
            const pending = pendingAdjustments[ingredient.id] ?? (tenantId
              ? readPendingInventoryAdjustment(window.localStorage, tenantId, ingredient.id) : null);
            const form = pending
              ? { delta: String(pending.quantityDelta), reason: pending.reason }
              : adjustments[ingredient.id] ?? { delta: "", reason: "" };
            return <article key={ingredient.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">{ingredient.name}</h3><p className="mt-1 text-xs text-[#78695B]">{quantity(ingredient.availableQuantity - ingredient.reservedQuantity)} {ingredient.baseUnit} available · {quantity(ingredient.reservedQuantity)} reserved</p></div><span className="rounded-full bg-[#EEF7F0] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#2A7B46]">{ingredient.active ? "Active" : "Inactive"}</span></div>
              {pending && <p role="status" className="mt-2 text-xs font-semibold text-[#92400E]">A previous adjustment may have completed. Retry these same values to confirm it safely.</p>}
              <div className="mt-3 grid gap-2 sm:grid-cols-[130px_1fr_auto]"><label className="sr-only" htmlFor={`stock-delta-${ingredient.id}`}>Stock adjustment for {ingredient.name}</label><input id={`stock-delta-${ingredient.id}`} type="number" step="0.001" value={form.delta} disabled={Boolean(pending)} onChange={(event) => setAdjustments((current) => ({ ...current, [ingredient.id]: { ...form, delta: event.target.value } }))} placeholder={`± ${ingredient.baseUnit}`} className="min-h-9 rounded-lg border border-[#D9CDB8] bg-white px-3 text-sm dark:border-[#43352A] dark:bg-[#1D1712]" /><label className="sr-only" htmlFor={`stock-reason-${ingredient.id}`}>Reason for {ingredient.name} adjustment</label><input id={`stock-reason-${ingredient.id}`} value={form.reason} disabled={Boolean(pending)} onChange={(event) => setAdjustments((current) => ({ ...current, [ingredient.id]: { ...form, reason: event.target.value } }))} placeholder="Reason for adjustment" maxLength={500} className="min-h-9 rounded-lg border border-[#D9CDB8] bg-white px-3 text-sm dark:border-[#43352A] dark:bg-[#1D1712]" /><Button size="sm" variant="secondary" disabled={!online || !form.delta || !form.reason.trim() || adjustMutation.isPending} onClick={() => {
                setError("");
                setNotice("");
                if (!tenantId || !Number.isFinite(Number(form.delta)) || !form.reason.trim()) {
                  setError("Enter an adjustment quantity and reason.");
                  return;
                }
                try {
                  const input = { quantityDelta: Number(form.delta), reason: form.reason.trim() };
                  const attempt = beginOrResumeInventoryAdjustment(
                    window.localStorage,
                    tenantId,
                    ingredient.id,
                    input,
                  );
                  setPendingAdjustments((current) => ({ ...current, [ingredient.id]: attempt }));
                  adjustMutation.mutate({
                    tenantId,
                    ingredient,
                    input,
                    idempotencyKey: attempt.idempotencyKey,
                  });
                } catch (failure) {
                  setError(failure instanceof Error ? failure.message : "Could not prepare the stock adjustment.");
                }
              }}>{pending ? "Retry" : "Adjust"}</Button></div>
            </article>;
          })}</div>}
        </section>
        <section className="overflow-hidden rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] shadow-sm dark:border-[#43352A] dark:bg-[#251D17]">
          <div className="flex items-center gap-3 border-b border-[#E4D8C3] px-4 py-4 dark:border-[#43352A]"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5ECE4] text-[#8A5634]"><ClipboardList size={18} /></span><div><h2 className="font-bold">Recipes</h2><p className="text-xs text-[#78695B]">Ingredients consumed per menu item</p></div></div>
          <div className="p-4">
            <label htmlFor="inventory-recipe-target" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#78695B]">Menu item or add-on</label>
            <select id="inventory-recipe-target" value={recipeTarget} onChange={(event) => { setRecipeTarget(event.target.value); setDraftRecipe({}); setRecipeUnit({}); setError(""); }} className="min-h-10 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm dark:border-[#43352A] dark:bg-[#1D1712]"><option value="">Choose a menu item</option>{targets.map((target) => <option key={target.value} value={target.value}>{target.label}</option>)}</select>
            {!selectedTarget ? <p className="mt-4 text-sm text-[#78695B]">Choose an item to view or edit its recipe.</p> : recipeQuery.isLoading ? <p className="mt-4 text-sm text-[#78695B]">Loading recipe…</p> : ingredients.length === 0 ? <p className="mt-4 text-sm text-[#78695B]">Add ingredients before configuring a recipe.</p> : <>
              <div className="mt-4 max-h-[420px] space-y-2 overflow-y-auto pr-1">{ingredients.filter((ingredient) => ingredient.active).map((ingredient) => <div key={ingredient.id} className="grid grid-cols-[1fr_120px] items-center gap-3 rounded-xl border border-[#EEE5D7] p-3 dark:border-[#43352A]"><span className="min-w-0"><span className="block truncate text-sm font-semibold">{ingredient.name}</span><span className="text-[11px] text-[#78695B]">per menu unit {recipeUnits(ingredient.baseUnit).length ? (
                <select aria-label={`${ingredient.name} recipe unit`} value={recipeUnit[ingredient.id] ?? ingredient.baseUnit}
                  disabled={recipeMutation.isPending}
                  onChange={(event) => setRecipeUnit((current) => ({ ...current, [ingredient.id]: event.target.value }))}
                  className="rounded border border-[#D9CDB8] bg-transparent text-xs">
                  {recipeUnits(ingredient.baseUnit).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                </select>
              ) : ingredient.baseUnit}</span></span><input type="number" min="0" step="0.001" aria-label={`${ingredient.name} quantity per menu unit`} value={draftRecipe[ingredient.id] ?? ""} onChange={(event) => setDraftRecipe((current) => ({ ...current, [ingredient.id]: event.target.value }))} placeholder="Not used" className="min-h-9 rounded-lg border border-[#D9CDB8] bg-white px-2 text-sm dark:border-[#43352A] dark:bg-[#1D1712]" /></div>)}</div>
              <div className="mt-4 flex items-center justify-between gap-3"><span className="text-xs text-[#78695B]">Blank quantities are removed from the recipe.</span><Button disabled={!online || isBusy || recipeQuery.isLoading} onClick={() => { setError(""); recipeMutation.mutate(); }}>Save recipe</Button></div>
            </>}
          </div>
        </section>
      </div>
    </main>
  );
}
