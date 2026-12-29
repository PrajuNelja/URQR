import { useState } from "react";
import { CalendarClock, Gift, Plus, Sparkles, Tag, Trash2 } from "lucide-react";
import type {
  ComboRule,
  CouponRule,
  HappyHourRule,
  PromoScheduleConfig,
  ScheduledMenuRule,
} from "../../../../lib/hotelSettingsApi";
import type { MenuCategoryDto, MenuItemDto } from "../Billing/catalogApi";

type PromoSubTab = "happyHours" | "scheduledMenus" | "combos" | "coupons";

const DAYS_OF_WEEK = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

interface PromoSettingsSectionProps {
  combosHappyHourEnabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  promoRules: PromoScheduleConfig;
  onChangePromoRules: (next: PromoScheduleConfig) => void;
  categories: MenuCategoryDto[];
  items: MenuItemDto[];
}

function makeRuleId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function toggleArrayItem(arr: string[], id: string): string[] {
  return arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];
}

export function PromoSettingsSection({
  combosHappyHourEnabled,
  onToggleEnabled,
  promoRules,
  onChangePromoRules,
  categories,
  items,
}: PromoSettingsSectionProps) {
  const [subTab, setSubTab] = useState<PromoSubTab>("happyHours");

  const clearZeroFocus = (val: string, apply: (next: string) => void) => {
    if (val === "0") apply("");
  };

  const addHappyHour = () => {
    const next: HappyHourRule = {
      id: makeRuleId("hh"),
      name: "Evening Happy Hour",
      discountType: "PERCENT",
      discountValue: 20,
      startTime: "16:00",
      endTime: "19:00",
      daysOfWeek: [...DAYS_OF_WEEK],
      targetType: "ALL",
      targetIds: [],
      maxQtyPerOrder: null,
      active: true,
    };
    onChangePromoRules({
      ...promoRules,
      happyHours: [...promoRules.happyHours, next],
    });
  };

  const updateHappyHour = (id: string, patch: Partial<HappyHourRule>) => {
    onChangePromoRules({
      ...promoRules,
      happyHours: promoRules.happyHours.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  };

  const removeHappyHour = (id: string) => {
    onChangePromoRules({
      ...promoRules,
      happyHours: promoRules.happyHours.filter((r) => r.id !== id),
    });
  };

  const addSchedule = () => {
    const firstCat = categories[0]?.id ? [categories[0].id] : [];
    const next: ScheduledMenuRule = {
      id: makeRuleId("sched"),
      name: "Breakfast Menu",
      startTime: "07:00",
      endTime: "11:00",
      daysOfWeek: [...DAYS_OF_WEEK],
      targetType: "CATEGORY",
      targetIds: firstCat,
      active: true,
    };
    onChangePromoRules({
      ...promoRules,
      scheduledMenus: [...promoRules.scheduledMenus, next],
    });
  };

  const updateSchedule = (id: string, patch: Partial<ScheduledMenuRule>) => {
    onChangePromoRules({
      ...promoRules,
      scheduledMenus: promoRules.scheduledMenus.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  };

  const removeSchedule = (id: string) => {
    onChangePromoRules({
      ...promoRules,
      scheduledMenus: promoRules.scheduledMenus.filter((r) => r.id !== id),
    });
  };

  const addCombo = () => {
    const existingIds = new Set(promoRules.combos.map((c) => c.comboItemId));
    const availableParent = items.find((d) => !existingIds.has(d.id)) ?? items[0];
    if (!availableParent || existingIds.has(availableParent.id)) return;
    const next: ComboRule = {
      comboItemId: availableParent.id,
      requiredItemIds: [],
      choiceGroups: [],
      discountType: "FIXED_PRICE",
      discountValue: availableParent.price ?? 199,
      maxQtyPerOrder: null,
      active: true,
    };
    onChangePromoRules({
      ...promoRules,
      combos: [...promoRules.combos, next],
    });
  };

  const updateCombo = (idx: number, patch: Partial<ComboRule>) => {
    onChangePromoRules({
      ...promoRules,
      combos: promoRules.combos.map((r, i) =>
        i === idx ? { ...r, ...patch } : r,
      ),
    });
  };

  const removeCombo = (idx: number) => {
    onChangePromoRules({
      ...promoRules,
      combos: promoRules.combos.filter((_, i) => i !== idx),
    });
  };

  const addCoupon = () => {
    const codeSuffix = String(promoRules.coupons.length + 1).padStart(2, "0");
    const next: CouponRule = {
      code: `SAVE${codeSuffix}`,
      discountType: "PERCENT",
      discountValue: 10,
      minSpendAmount: 300,
      maxDiscountAmount: 150,
      active: true,
    };
    onChangePromoRules({
      ...promoRules,
      coupons: [...promoRules.coupons, next],
    });
  };

  const updateCoupon = (idx: number, patch: Partial<CouponRule>) => {
    onChangePromoRules({
      ...promoRules,
      coupons: promoRules.coupons.map((c, i) =>
        i === idx ? { ...c, ...patch } : c,
      ),
    });
  };

  const removeCoupon = (idx: number) => {
    onChangePromoRules({
      ...promoRules,
      coupons: promoRules.coupons.filter((_, i) => i !== idx),
    });
  };

  return (
    <section
      data-testid="promo-schedule-settings"
      className="p-[20px] rounded-[16px] border border-[#E4D8C3] bg-[#FFFDF8] flex flex-col gap-[16px] shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <div className="flex items-center gap-[8px]">
          <Sparkles size={18} className="text-[#8B5E3C]" />
          <div>
            <h2 className="text-[15px] font-bold text-[#3B2A1E]">
              Combos, Happy Hour &amp; Scheduled Menus
            </h2>
            <p className="text-[12px] text-[#7A6A5A]">
              Manage time-window offers, breakfast/dinner menu schedules, bundle combos, and promo codes across all chairs and takeaway.
            </p>
          </div>
        </div>
        <label className="flex items-center gap-[8px] px-[12px] py-[8px] rounded-[10px] border border-[#E4D8C3] bg-white cursor-pointer text-[13px] font-semibold text-[#3B2A1E]">
          <input
            type="checkbox"
            data-testid="toggle-combos-happy-hour"
            checked={combosHappyHourEnabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="h-[16px] w-[16px] shrink-0 accent-[#5C3D26] cursor-pointer"
          />
          <span>Enable Combos, Happy Hour &amp; Schedules</span>
        </label>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-[8px] border-b border-[#E4D8C3] pb-[10px]">
        {([
          { id: "happyHours", label: `Happy Hours (${promoRules.happyHours.length})`, icon: Sparkles },
          { id: "scheduledMenus", label: `Scheduled Menus (${promoRules.scheduledMenus.length})`, icon: CalendarClock },
          { id: "combos", label: `Combo Meals (${promoRules.combos.length})`, icon: Gift },
          { id: "coupons", label: `Coupons (${promoRules.coupons.length})`, icon: Tag },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-[6px] px-[12px] py-[7px] rounded-[10px] text-[12.5px] font-bold transition-colors cursor-pointer ${
                active
                  ? "bg-[#5C3D26] text-white"
                  : "border border-[#E4D8C3] bg-white text-[#5C3D26] hover:bg-[#FAF3E6]"
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Happy Hours */}
      {subTab === "happyHours" && (
        <div className="flex flex-col gap-[12px]">
          <div className="flex items-center justify-between">
            <p className="text-[12px] text-[#7A6A5A]">
              Discounts apply to the base dish only; add-ons and upgrades stay at normal price. Overnight windows (e.g. 22:00 to 01:00) are supported.
            </p>
            <button
              type="button"
              onClick={addHappyHour}
              className="inline-flex items-center gap-[6px] px-[12px] py-[7px] rounded-[10px] bg-[#5C3D26] text-white text-[12px] font-bold cursor-pointer hover:bg-[#49301D] shrink-0"
            >
              <Plus size={14} />
              <span>Add Happy Hour</span>
            </button>
          </div>
          {promoRules.happyHours.length === 0 ? (
            <p className="rounded-[10px] border border-dashed border-[#DFCBB3] bg-white px-[14px] py-[12px] text-[12.5px] text-[#7A6A5A]">
              No Happy Hour windows configured yet.
            </p>
          ) : (
            promoRules.happyHours.map((rule) => (
              <div
                key={rule.id}
                className="rounded-[12px] border border-[#E4D8C3] bg-white p-[14px] flex flex-col gap-[10px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-[10px]">
                  <input
                    type="text"
                    value={rule.name}
                    onChange={(e) => updateHappyHour(rule.id, { name: e.target.value })}
                    placeholder="Happy Hour Name"
                    className="h-[34px] flex-1 min-w-[180px] px-[10px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[13px] font-semibold text-[#3B2A1E]"
                  />
                  <div className="flex items-center gap-[10px]">
                    <label className="flex items-center gap-[6px] text-[12px] font-semibold text-[#3B2A1E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.active}
                        onChange={(e) => updateHappyHour(rule.id, { active: e.target.checked })}
                        className="accent-[#5C3D26]"
                      />
                      <span>Active</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeHappyHour(rule.id)}
                      aria-label={`Delete ${rule.name}`}
                      className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-[8px]">
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Offer Type</span>
                    <select
                      value={rule.discountType}
                      onChange={(e) =>
                        updateHappyHour(rule.id, {
                          discountType: e.target.value as HappyHourRule["discountType"],
                        })
                      }
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] text-[#3B2A1E]"
                    >
                      <option value="PERCENT">% Off</option>
                      <option value="FLAT_AMOUNT">Flat ₹ Off</option>
                      <option value="FIXED_PRICE">Fixed Price (₹)</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Value</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={String(rule.discountValue)}
                      onFocus={() =>
                        clearZeroFocus(String(rule.discountValue), (v) =>
                          updateHappyHour(rule.id, { discountValue: Number(v || 0) }),
                        )
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw !== "" && !/^\d*\.?\d{0,2}$/.test(raw)) return;
                        updateHappyHour(rule.id, {
                          discountValue: raw === "" ? 0 : Number(raw),
                        });
                      }}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Start (HH:mm)</span>
                    <input
                      type="time"
                      value={rule.startTime}
                      onChange={(e) => updateHappyHour(rule.id, { startTime: e.target.value })}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>End (HH:mm)</span>
                    <input
                      type="time"
                      value={rule.endTime}
                      onChange={(e) => updateHappyHour(rule.id, { endTime: e.target.value })}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Max Qty / Order</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Unlimited"
                      value={rule.maxQtyPerOrder == null ? "" : String(rule.maxQtyPerOrder)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw !== "" && !/^\d{0,2}$/.test(raw)) return;
                        updateHappyHour(rule.id, {
                          maxQtyPerOrder: raw === "" ? null : Math.max(1, Number(raw)),
                        });
                      }}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-[6px]">
                  <span className="text-[11px] font-semibold text-[#5C3D26] mr-1">Days:</span>
                  {DAYS_OF_WEEK.map((day) => {
                    const selected = rule.daysOfWeek.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          updateHappyHour(rule.id, {
                            daysOfWeek: toggleArrayItem(rule.daysOfWeek, day),
                          })
                        }
                        className={`px-[8px] py-[3px] rounded-full text-[11px] font-bold cursor-pointer ${
                          selected
                            ? "bg-[#5C3D26] text-white"
                            : "border border-[#E4D8C3] bg-[#FAF3E6] text-[#7A6A5A]"
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-[10px]">
                  <label className="flex items-center gap-[6px] text-[11.5px] font-semibold text-[#5C3D26]">
                    <span>Applies To:</span>
                    <select
                      value={rule.targetType}
                      onChange={(e) =>
                        updateHappyHour(rule.id, {
                          targetType: e.target.value as HappyHourRule["targetType"],
                          targetIds: [],
                        })
                      }
                      className="h-[30px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12px] text-[#3B2A1E]"
                    >
                      <option value="ALL">Entire Menu</option>
                      <option value="CATEGORY">Selected Categories</option>
                      <option value="ITEM">Selected Dishes</option>
                    </select>
                  </label>
                </div>

                {rule.targetType === "CATEGORY" && (
                  <div className="flex flex-wrap gap-[6px]">
                    {categories.map((cat) => {
                      const checked = rule.targetIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            updateHappyHour(rule.id, {
                              targetIds: toggleArrayItem(rule.targetIds, cat.id),
                            })
                          }
                          className={`px-[10px] py-[4px] rounded-full text-[11.5px] font-semibold cursor-pointer ${
                            checked
                              ? "bg-[#8B5E3C] text-white"
                              : "border border-[#E4D8C3] bg-[#FFFDF8] text-[#5C3D26]"
                          }`}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {rule.targetType === "ITEM" && (
                  <div className="flex flex-wrap gap-[6px] max-h-[110px] overflow-y-auto">
                    {items.map((dish) => {
                      const checked = rule.targetIds.includes(dish.id);
                      return (
                        <button
                          key={dish.id}
                          type="button"
                          onClick={() =>
                            updateHappyHour(rule.id, {
                              targetIds: toggleArrayItem(rule.targetIds, dish.id),
                            })
                          }
                          className={`px-[10px] py-[4px] rounded-full text-[11.5px] font-semibold cursor-pointer ${
                            checked
                              ? "bg-[#8B5E3C] text-white"
                              : "border border-[#E4D8C3] bg-[#FFFDF8] text-[#5C3D26]"
                          }`}
                        >
                          {dish.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Scheduled Menus */}
      {subTab === "scheduledMenus" && (
        <div className="flex flex-col gap-[12px]">
          <div className="flex items-center justify-between">
            <p className="text-[12px] text-[#7A6A5A]">
              Restrict assigned categories or dishes to Breakfast, Lunch, or Dinner windows. Outside the window, guests and waiters see when the menu starts or ended.
            </p>
            <button
              type="button"
              onClick={addSchedule}
              className="inline-flex items-center gap-[6px] px-[12px] py-[7px] rounded-[10px] bg-[#5C3D26] text-white text-[12px] font-bold cursor-pointer hover:bg-[#49301D] shrink-0"
            >
              <Plus size={14} />
              <span>Add Schedule</span>
            </button>
          </div>
          {promoRules.scheduledMenus.length === 0 ? (
            <p className="rounded-[10px] border border-dashed border-[#DFCBB3] bg-white px-[14px] py-[12px] text-[12.5px] text-[#7A6A5A]">
              No scheduled menu windows configured. All items remain available all day.
            </p>
          ) : (
            promoRules.scheduledMenus.map((rule) => (
              <div
                key={rule.id}
                className="rounded-[12px] border border-[#E4D8C3] bg-white p-[14px] flex flex-col gap-[10px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-[10px]">
                  <input
                    type="text"
                    value={rule.name}
                    onChange={(e) => updateSchedule(rule.id, { name: e.target.value })}
                    placeholder="Schedule Name (e.g. Breakfast)"
                    className="h-[34px] flex-1 min-w-[180px] px-[10px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[13px] font-semibold text-[#3B2A1E]"
                  />
                  <div className="flex items-center gap-[10px]">
                    <label className="flex items-center gap-[6px] text-[12px] font-semibold text-[#3B2A1E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.active}
                        onChange={(e) => updateSchedule(rule.id, { active: e.target.checked })}
                        className="accent-[#5C3D26]"
                      />
                      <span>Active</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeSchedule(rule.id)}
                      aria-label={`Delete ${rule.name}`}
                      className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-[8px] max-w-[320px]">
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Start (HH:mm)</span>
                    <input
                      type="time"
                      value={rule.startTime}
                      onChange={(e) => updateSchedule(rule.id, { startTime: e.target.value })}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>End (HH:mm)</span>
                    <input
                      type="time"
                      value={rule.endTime}
                      onChange={(e) => updateSchedule(rule.id, { endTime: e.target.value })}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-[6px]">
                  <span className="text-[11px] font-semibold text-[#5C3D26] mr-1">Days:</span>
                  {DAYS_OF_WEEK.map((day) => {
                    const selected = rule.daysOfWeek.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          updateSchedule(rule.id, {
                            daysOfWeek: toggleArrayItem(rule.daysOfWeek, day),
                          })
                        }
                        className={`px-[8px] py-[3px] rounded-full text-[11px] font-bold cursor-pointer ${
                          selected
                            ? "bg-[#5C3D26] text-white"
                            : "border border-[#E4D8C3] bg-[#FAF3E6] text-[#7A6A5A]"
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-[10px]">
                  <label className="flex items-center gap-[6px] text-[11.5px] font-semibold text-[#5C3D26]">
                    <span>Applies To:</span>
                    <select
                      value={rule.targetType}
                      onChange={(e) =>
                        updateSchedule(rule.id, {
                          targetType: e.target.value as ScheduledMenuRule["targetType"],
                          targetIds: [],
                        })
                      }
                      className="h-[30px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12px] text-[#3B2A1E]"
                    >
                      <option value="CATEGORY">Categories</option>
                      <option value="ITEM">Individual Dishes</option>
                    </select>
                  </label>
                </div>

                {rule.targetType === "CATEGORY" ? (
                  <div className="flex flex-wrap gap-[6px]">
                    {categories.map((cat) => {
                      const checked = rule.targetIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            updateSchedule(rule.id, {
                              targetIds: toggleArrayItem(rule.targetIds, cat.id),
                            })
                          }
                          className={`px-[10px] py-[4px] rounded-full text-[11.5px] font-semibold cursor-pointer ${
                            checked
                              ? "bg-[#8B5E3C] text-white"
                              : "border border-[#E4D8C3] bg-[#FFFDF8] text-[#5C3D26]"
                          }`}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-[6px] max-h-[100px] overflow-y-auto">
                    {items.map((dish) => {
                      const checked = rule.targetIds.includes(dish.id);
                      return (
                        <button
                          key={dish.id}
                          type="button"
                          onClick={() =>
                            updateSchedule(rule.id, {
                              targetIds: toggleArrayItem(rule.targetIds, dish.id),
                            })
                          }
                          className={`px-[10px] py-[4px] rounded-full text-[11.5px] font-semibold cursor-pointer ${
                            checked
                              ? "bg-[#8B5E3C] text-white"
                              : "border border-[#E4D8C3] bg-[#FFFDF8] text-[#5C3D26]"
                          }`}
                        >
                          {dish.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 3: Combo Meals */}
      {subTab === "combos" && (
        <div className="flex flex-col gap-[12px]">
          <div className="flex items-center justify-between">
            <p className="text-[12px] text-[#7A6A5A]">
              Bundle multiple kitchen dishes under a combo menu item. If any required child dish sells out, the combo disables automatically.
            </p>
            <button
              type="button"
              onClick={addCombo}
              disabled={items.length === 0}
              className="inline-flex items-center gap-[6px] px-[12px] py-[7px] rounded-[10px] bg-[#5C3D26] text-white text-[12px] font-bold cursor-pointer hover:bg-[#49301D] disabled:opacity-50 shrink-0"
            >
              <Plus size={14} />
              <span>Add Combo</span>
            </button>
          </div>
          {promoRules.combos.length === 0 ? (
            <p className="rounded-[10px] border border-dashed border-[#DFCBB3] bg-white px-[14px] py-[12px] text-[12.5px] text-[#7A6A5A]">
              No combos configured yet.
            </p>
          ) : (
            promoRules.combos.map((combo, comboIdx) => {
              const parentDish = items.find((d) => d.id === combo.comboItemId);
              return (
              <div
                key={`${comboIdx}-${combo.comboItemId}`}
                className="rounded-[12px] border border-[#E4D8C3] bg-white p-[14px] flex flex-col gap-[10px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-[10px]">
                  <span className="text-[13px] font-bold text-[#3B2A1E]">
                    Combo: {parentDish?.name ?? combo.comboItemId}
                  </span>
                  <div className="flex items-center gap-[10px]">
                    <label className="flex items-center gap-[6px] text-[12px] font-semibold text-[#3B2A1E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={combo.active}
                        onChange={(e) => updateCombo(comboIdx, { active: e.target.checked })}
                        className="accent-[#5C3D26]"
                      />
                      <span>Active</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeCombo(comboIdx)}
                      aria-label={`Delete combo ${parentDish?.name ?? combo.comboItemId}`}
                      className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-[8px]">
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26] sm:col-span-2">
                    <span>Combo Parent Menu Item</span>
                    <select
                      value={combo.comboItemId}
                      onChange={(e) => updateCombo(comboIdx, { comboItemId: e.target.value })}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] text-[#3B2A1E]"
                    >
                      <option value="">Select combo item...</option>
                      {items.map((dish) => (
                        <option key={dish.id} value={dish.id}>
                          {dish.name} (₹{dish.price})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Pricing Rule</span>
                    <select
                      value={combo.discountType}
                      onChange={(e) =>
                        updateCombo(comboIdx, {
                          discountType: e.target.value as ComboRule["discountType"],
                        })
                      }
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] text-[#3B2A1E]"
                    >
                      <option value="FIXED_PRICE">Fixed Combo Price (₹)</option>
                      <option value="PERCENT">% Off Base</option>
                      <option value="FLAT_AMOUNT">Flat ₹ Off Base</option>
                      <option value="NONE">Use Base Price</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                    <span>Value</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={String(combo.discountValue)}
                      onFocus={() =>
                        clearZeroFocus(String(combo.discountValue), (v) =>
                          updateCombo(comboIdx, { discountValue: Number(v || 0) }),
                        )
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw !== "" && !/^\d*\.?\d{0,2}$/.test(raw)) return;
                        updateCombo(comboIdx, {
                          discountValue: raw === "" ? 0 : Number(raw),
                        });
                      }}
                      className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-[4px]">
                  <span className="text-[11px] font-semibold text-[#5C3D26]">
                    Included Dishes (appear on every child kitchen station automatically):
                  </span>
                  <div className="flex flex-wrap gap-[6px] max-h-[110px] overflow-y-auto">
                    {items
                      .filter((dish) => dish.id !== combo.comboItemId)
                      .map((dish) => {
                        const checked = combo.requiredItemIds.includes(dish.id);
                        return (
                          <button
                            key={dish.id}
                            type="button"
                            onClick={() =>
                              updateCombo(comboIdx, {
                                requiredItemIds: toggleArrayItem(
                                  combo.requiredItemIds,
                                  dish.id,
                                ),
                              })
                            }
                            className={`px-[10px] py-[4px] rounded-full text-[11.5px] font-semibold cursor-pointer ${
                              checked
                                ? "bg-[#8B5E3C] text-white"
                                : "border border-[#E4D8C3] bg-[#FFFDF8] text-[#5C3D26]"
                            }`}
                          >
                            {dish.name}
                          </button>
                        );
                      })}
                  </div>
                </div>

                <div className="flex flex-col gap-[6px] border-t border-[#EFE5D6] pt-[8px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[#5C3D26]">
                      Custom Choice Groups (e.g. Choose Drink / Side Upgrade):
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateCombo(comboIdx, {
                          choiceGroups: [
                            ...combo.choiceGroups,
                            {
                              id: makeRuleId("grp"),
                              label: "Choose Side / Drink",
                              required: true,
                              options: items
                                .filter((d) => d.id !== combo.comboItemId)
                                .slice(0, 2)
                                .map((d) => ({
                                  menuItemId: d.id,
                                  label: d.name,
                                  priceDeltaPaise: 0,
                                })),
                            },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-[4px] px-[8px] py-[4px] rounded-[8px] border border-[#E4D8C3] bg-[#FAF3E6] text-[11px] font-bold text-[#5C3D26] cursor-pointer"
                    >
                      <Plus size={12} />
                      <span>Add Choice Group</span>
                    </button>
                  </div>
                  {combo.choiceGroups.map((group) => (
                    <div
                      key={group.id}
                      className="rounded-[10px] border border-[#EFE5D6] bg-[#FAF6EF] p-[10px] flex flex-col gap-[8px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-[8px]">
                        <input
                          type="text"
                          value={group.label}
                          onChange={(e) =>
                            updateCombo(comboIdx, {
                              choiceGroups: combo.choiceGroups.map((g) =>
                                g.id === group.id ? { ...g, label: e.target.value } : g,
                              ),
                            })
                          }
                          placeholder="Group label (e.g. Choose Drink)"
                          className="h-[30px] flex-1 min-w-[160px] px-[8px] rounded-[6px] border border-[#E4D8C3] bg-white text-[12px] font-semibold text-[#3B2A1E]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateCombo(comboIdx, {
                              choiceGroups: combo.choiceGroups.map((g) =>
                                g.id === group.id
                                  ? {
                                      ...g,
                                      options: [
                                        ...g.options,
                                        {
                                          menuItemId: items[0]?.id ?? "",
                                          label: items[0]?.name ?? "Option",
                                          priceDeltaPaise: 0,
                                        },
                                      ],
                                    }
                                  : g,
                              ),
                            })
                          }
                          className="px-[8px] py-[4px] rounded-[6px] bg-[#5C3D26] text-white text-[11px] font-bold cursor-pointer"
                        >
                          + Option
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateCombo(comboIdx, {
                              choiceGroups: combo.choiceGroups.filter((g) => g.id !== group.id),
                            })
                          }
                          className="text-[11px] font-bold text-[#B91C1C] cursor-pointer"
                        >
                          Remove Group
                        </button>
                      </div>
                      {group.options.map((opt, optIdx) => (
                        <div key={`${group.id}-opt-${optIdx}`} className="flex flex-wrap items-center gap-[6px]">
                          <select
                            value={opt.menuItemId}
                            onChange={(e) => {
                              const picked = items.find((d) => d.id === e.target.value);
                              updateCombo(comboIdx, {
                                choiceGroups: combo.choiceGroups.map((g) =>
                                  g.id === group.id
                                    ? {
                                        ...g,
                                        options: g.options.map((o, idx) =>
                                          idx === optIdx
                                            ? {
                                                ...o,
                                                menuItemId: e.target.value,
                                                label: picked?.name ?? o.label,
                                              }
                                            : o,
                                        ),
                                      }
                                    : g,
                                ),
                              });
                            }}
                            className="h-[30px] flex-1 min-w-[140px] px-[8px] rounded-[6px] border border-[#E4D8C3] bg-white text-[12px] text-[#3B2A1E]"
                          >
                            {items.map((dish) => (
                              <option key={dish.id} value={dish.id}>
                                {dish.name}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-[4px] text-[11px] font-semibold text-[#5C3D26]">
                            <span>+₹</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={String(Math.round(opt.priceDeltaPaise / 100))}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw !== "" && !/^\d{0,5}$/.test(raw)) return;
                                const deltaPaise = raw === "" ? 0 : Number(raw) * 100;
                                updateCombo(comboIdx, {
                                  choiceGroups: combo.choiceGroups.map((g) =>
                                    g.id === group.id
                                      ? {
                                          ...g,
                                          options: g.options.map((o, idx) =>
                                            idx === optIdx ? { ...o, priceDeltaPaise: deltaPaise } : o,
                                          ),
                                        }
                                      : g,
                                  ),
                                });
                              }}
                              className="h-[30px] w-[72px] px-[6px] rounded-[6px] border border-[#E4D8C3] bg-white text-[12px] font-mono text-[#3B2A1E]"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              updateCombo(comboIdx, {
                                choiceGroups: combo.choiceGroups.map((g) =>
                                  g.id === group.id
                                    ? {
                                        ...g,
                                        options: g.options.filter((_, idx) => idx !== optIdx),
                                      }
                                    : g,
                                ),
                              })
                            }
                            className="text-[11px] font-bold text-[#B91C1C] cursor-pointer px-1"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            );
            })
          )}
        </div>
      )}

      {/* Tab 4: Promo Coupons */}
      {subTab === "coupons" && (
        <div className="flex flex-col gap-[12px]">
          <div className="flex items-center justify-between">
            <p className="text-[12px] text-[#7A6A5A]">
              Coupons apply only on regular dishes and require the post-offer bill to meet the minimum spend threshold.
            </p>
            <button
              type="button"
              onClick={addCoupon}
              className="inline-flex items-center gap-[6px] px-[12px] py-[7px] rounded-[10px] bg-[#5C3D26] text-white text-[12px] font-bold cursor-pointer hover:bg-[#49301D] shrink-0"
            >
              <Plus size={14} />
              <span>Add Coupon</span>
            </button>
          </div>
          {promoRules.coupons.length === 0 ? (
            <p className="rounded-[10px] border border-dashed border-[#DFCBB3] bg-white px-[14px] py-[12px] text-[12.5px] text-[#7A6A5A]">
              No promo coupons configured yet.
            </p>
          ) : (
            promoRules.coupons.map((coupon, idx) => (
              <div
                key={`${idx}-${coupon.code}`}
                className="rounded-[12px] border border-[#E4D8C3] bg-white p-[14px] grid grid-cols-2 sm:grid-cols-6 gap-[8px] items-end"
              >
                <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                  <span>Code</span>
                  <input
                    type="text"
                    maxLength={24}
                    value={coupon.code}
                    onChange={(e) =>
                      updateCoupon(idx, { code: e.target.value.toUpperCase() })
                    }
                    className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono font-bold uppercase text-[#3B2A1E]"
                  />
                </label>
                <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                  <span>Type</span>
                  <select
                    value={coupon.discountType}
                    onChange={(e) =>
                      updateCoupon(idx, {
                        discountType: e.target.value as CouponRule["discountType"],
                      })
                    }
                    className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] text-[#3B2A1E]"
                  >
                    <option value="PERCENT">% Off</option>
                    <option value="FLAT_AMOUNT">Flat ₹ Off</option>
                  </select>
                </label>
                <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                  <span>Value</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(coupon.discountValue)}
                    onFocus={() =>
                      clearZeroFocus(String(coupon.discountValue), (v) =>
                        updateCoupon(idx, { discountValue: Number(v || 0) }),
                      )
                    }
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw !== "" && !/^\d*\.?\d{0,2}$/.test(raw)) return;
                      updateCoupon(idx, {
                        discountValue: raw === "" ? 0 : Number(raw),
                      });
                    }}
                    className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                  />
                </label>
                <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                  <span>Min Bill (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(coupon.minSpendAmount)}
                    onFocus={() =>
                      clearZeroFocus(String(coupon.minSpendAmount), (v) =>
                        updateCoupon(idx, { minSpendAmount: Number(v || 0) }),
                      )
                    }
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw !== "" && !/^\d*\.?\d{0,2}$/.test(raw)) return;
                      updateCoupon(idx, {
                        minSpendAmount: raw === "" ? 0 : Number(raw),
                      });
                    }}
                    className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                  />
                </label>
                <label className="flex flex-col gap-[3px] text-[11px] font-semibold text-[#5C3D26]">
                  <span>Max Cap (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="No cap"
                    value={coupon.maxDiscountAmount == null ? "" : String(coupon.maxDiscountAmount)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw !== "" && !/^\d*\.?\d{0,2}$/.test(raw)) return;
                      updateCoupon(idx, {
                        maxDiscountAmount: raw === "" ? null : Number(raw),
                      });
                    }}
                    className="h-[34px] px-[8px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[12.5px] font-mono text-[#3B2A1E]"
                  />
                </label>
                <div className="flex items-center justify-between gap-[6px]">
                  <label className="flex items-center gap-[5px] text-[12px] font-semibold text-[#3B2A1E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={coupon.active}
                      onChange={(e) => updateCoupon(idx, { active: e.target.checked })}
                      className="accent-[#5C3D26]"
                    />
                    <span>Active</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeCoupon(idx)}
                    aria-label={`Delete coupon ${coupon.code}`}
                    className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
