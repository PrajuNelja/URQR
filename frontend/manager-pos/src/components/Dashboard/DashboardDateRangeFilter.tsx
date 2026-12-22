import { useEffect, useMemo, useRef, useState } from "react";
import {
  dashboardDateFromIso,
  dashboardDateToIso,
  formatDashboardCompactRange,
  resolveDashboardDatePreset,
} from "./DashboardDateRange";

interface DashboardDateRangeFilterProps {
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
}

export function DashboardDateRangeFilter({
  from,
  to,
  onApply,
}: DashboardDateRangeFilterProps) {
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState("Custom");
  const [tempFrom, setTempFrom] = useState(from);
  const [tempTo, setTempTo] = useState(to);
  const [pickingStep, setPickingStep] = useState<"start" | "end">("start");

  const [viewYear, setViewYear] = useState(() => {
    try {
      return dashboardDateFromIso(from).getFullYear();
    } catch {
      return 2026;
    }
  });
  const [viewMonth, setViewMonth] = useState(() => {
    try {
      return dashboardDateFromIso(from).getMonth();
    } catch {
      return 9;
    }
  });

  const dateFilterBtnRef = useRef<HTMLButtonElement>(null);
  const datePopoverRef = useRef<HTMLDivElement>(null);

  // Handle outside clicks for date popover
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        datePopoverOpen &&
        datePopoverRef.current &&
        !datePopoverRef.current.contains(e.target as Node) &&
        dateFilterBtnRef.current &&
        !dateFilterBtnRef.current.contains(e.target as Node)
      ) {
        setDatePopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && datePopoverOpen) {
        setDatePopoverOpen(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("click", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [datePopoverOpen]);

  const calendarGrid = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startDayOfWeek = firstDay.getDay(); // 0 = Sunday
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{
      day: number;
      iso: string;
      isMuted: boolean;
    }> = [];

    // Prev month trailing days
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const prevDate = new Date(viewYear, viewMonth - 1, d);
      cells.push({
        day: d,
        iso: dashboardDateToIso(prevDate),
        isMuted: true,
      });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const currDate = new Date(viewYear, viewMonth, d);
      cells.push({
        day: d,
        iso: dashboardDateToIso(currDate),
        isMuted: false,
      });
    }

    // Next month leading days to complete grid
    const totalCells = cells.length > 35 ? 42 : 35;
    const remaining = totalCells - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const nextDate = new Date(viewYear, viewMonth + 1, d);
      cells.push({
        day: d,
        iso: dashboardDateToIso(nextDate),
        isMuted: true,
      });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const formatInputDate = (iso: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!match) return iso;
    return `${match[3]}/${match[2]}/${match[1]}`;
  };

  const toValidIso = (year: number, month: number, day: number): string | null => {
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      year < 1970 ||
      year > 2100 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return null;
    }
    const candidate = new Date(year, month - 1, day);
    if (
      candidate.getFullYear() !== year ||
      candidate.getMonth() !== month - 1 ||
      candidate.getDate() !== day
    ) {
      return null;
    }
    return dashboardDateToIso(candidate);
  };

  const parseTypedDate = (
    raw: string,
    fallbackIso: string,
    allowPartial: boolean,
  ): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const isoMatch = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(trimmed);
    if (isoMatch) {
      return toValidIso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    }

    const dmyFullMatch = /^(\d{1,2})[/.\s-](\d{1,2})[/.\s-](\d{4})$/.exec(trimmed);
    if (dmyFullMatch) {
      return toValidIso(
        Number(dmyFullMatch[3]),
        Number(dmyFullMatch[2]),
        Number(dmyFullMatch[1]),
      );
    }

    if (!allowPartial) return null;

    let baseYear = viewYear;
    let baseMonth = viewMonth + 1;
    try {
      const fb = dashboardDateFromIso(fallbackIso);
      baseYear = fb.getFullYear();
      baseMonth = fb.getMonth() + 1;
    } catch {
      // use active calendar month/year
    }

    const dmMatch = /^(\d{1,2})[/.\s-](\d{1,2})$/.exec(trimmed);
    if (dmMatch) {
      return toValidIso(baseYear, Number(dmMatch[2]), Number(dmMatch[1]));
    }

    const dayOnlyMatch = /^(\d{1,2})$/.exec(trimmed);
    if (dayOnlyMatch) {
      return toValidIso(baseYear, baseMonth, Number(dayOnlyMatch[1]));
    }

    return null;
  };

  const [fromInputText, setFromInputText] = useState(() => formatInputDate(from));
  const [toInputText, setToInputText] = useState(() => formatInputDate(to));

  const handleCellClick = (iso: string) => {
    if (pickingStep === "start") {
      setTempFrom(iso);
      setFromInputText(formatInputDate(iso));
      if (iso > tempTo) {
        setTempTo(iso);
        setToInputText(formatInputDate(iso));
      }
      setPickingStep("end");
      setSelectedPreset("Custom");
    } else {
      if (iso < tempFrom) {
        setTempFrom(iso);
        setFromInputText(formatInputDate(iso));
        setPickingStep("end");
      } else {
        setTempTo(iso);
        setToInputText(formatInputDate(iso));
        setPickingStep("start");
      }
      setSelectedPreset("Custom");
    }
  };

  const syncBoundaryFromText = (boundary: "start" | "end", raw: string, commitPartial: boolean) => {
    const fallbackIso = boundary === "start" ? tempFrom : tempTo;
    const parsedIso = parseTypedDate(raw, fallbackIso, commitPartial);
    if (!parsedIso) {
      if (commitPartial) {
        if (boundary === "start") setFromInputText(formatInputDate(tempFrom));
        else setToInputText(formatInputDate(tempTo));
      }
      return fallbackIso;
    }
    if (boundary === "start") {
      setTempFrom(parsedIso);
      setFromInputText(commitPartial ? formatInputDate(parsedIso) : raw);
      if (parsedIso > tempTo) {
        setTempTo(parsedIso);
        setToInputText(formatInputDate(parsedIso));
      }
    } else {
      setTempTo(parsedIso);
      setToInputText(commitPartial ? formatInputDate(parsedIso) : raw);
      if (parsedIso < tempFrom) {
        setTempFrom(parsedIso);
        setFromInputText(formatInputDate(parsedIso));
      }
    }
    setSelectedPreset("Custom");
    try {
      const target = dashboardDateFromIso(parsedIso);
      setViewYear(target.getFullYear());
      setViewMonth(target.getMonth());
    } catch {
      // keep current calendar view
    }
    return parsedIso;
  };

  const handlePresetSelect = (preset: string) => {
    setSelectedPreset(preset);
    if (preset === "Custom") {
      setPickingStep("start");
      return;
    }
    const resolved = resolveDashboardDatePreset(
      preset as "Today" | "Yesterday" | "Last 7D"
    );
    setTempFrom(resolved.from);
    setTempTo(resolved.to);
    setFromInputText(formatInputDate(resolved.from));
    setToInputText(formatInputDate(resolved.to));
    setPickingStep("start");
    try {
      const targetDate = dashboardDateFromIso(resolved.from);
      setViewYear(targetDate.getFullYear());
      setViewMonth(targetDate.getMonth());
    } catch {
      // keep view
    }
  };

  const handleApplyRange = () => {
    const resolvedFrom = parseTypedDate(fromInputText, tempFrom, true) ?? tempFrom;
    const resolvedTo = parseTypedDate(toInputText, tempTo, true) ?? tempTo;
    const [finalFrom, finalTo] =
      resolvedFrom <= resolvedTo
        ? [resolvedFrom, resolvedTo]
        : [resolvedTo, resolvedFrom];
    setTempFrom(finalFrom);
    setTempTo(finalTo);
    setFromInputText(formatInputDate(finalFrom));
    setToInputText(formatInputDate(finalTo));
    onApply(finalFrom, finalTo);
    setDatePopoverOpen(false);
  };

  const rangeDaysCount = useMemo(() => {
    try {
      const fromDate = dashboardDateFromIso(tempFrom);
      const toDate = dashboardDateFromIso(tempTo);
      const diffTime = Math.abs(toDate.getTime() - fromDate.getTime());
      return Math.round(diffTime / 86400000) + 1;
    } catch {
      return 1;
    }
  }, [tempFrom, tempTo]);

  return (
    <div className="relative">
      <button
        ref={dateFilterBtnRef}
        type="button"
        id="dateFilterBtn"
        aria-expanded={datePopoverOpen}
        aria-haspopup="dialog"
        onClick={() => {
          if (!datePopoverOpen) {
            setTempFrom(from);
            setTempTo(to);
            setFromInputText(formatInputDate(from));
            setToInputText(formatInputDate(to));
            setPickingStep("start");
            try {
              const d = dashboardDateFromIso(from);
              setViewYear(d.getFullYear());
              setViewMonth(d.getMonth());
            } catch {
              // keep view
            }
          }
          setDatePopoverOpen((prev) => !prev);
        }}
        className="h-10 px-space-md bg-[#FFFDF8] border border-[#E4D8C3] rounded-lg shadow-sm hover:bg-[#FAF3E6] transition-all flex items-center gap-space-sm text-[#3B2A1E] font-label-lg text-xs font-semibold cursor-pointer"
      >
        <span className="material-symbols-outlined text-[18px] text-[#8B5E3C]">
          calendar_today
        </span>
        <span id="dateFilterLabel">
          {selectedPreset !== "Custom" ? selectedPreset : "Custom Range"}
        </span>
        <span
          className="px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E4D8C3] font-ticket-mono text-[11px] text-[#7A6A5A]"
          style={{ fontFamily: "'JetBrains Mono', monospace" }}
        >
          {formatDashboardCompactRange({ from, to })}
        </span>
        <span
          id="dateChevron"
          className={`material-symbols-outlined text-[18px] text-[#7A6A5A] transition-transform duration-200 ${
            datePopoverOpen ? "rotate-180" : ""
          }`}
        >
          expand_more
        </span>
      </button>

      {/* Custom Range Date Popover */}
      {datePopoverOpen && (
        <div
          ref={datePopoverRef}
          id="datePopover"
          role="dialog"
          aria-label="Filter Analytics Range"
          className="absolute top-full right-0 mt-2 w-96 max-w-[calc(100vw-32px)] p-5 bg-[#FFFDF8] rounded-xl shadow-2xl z-50 flex flex-col gap-4 border border-[#E4D8C3]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#7A6A5A] uppercase tracking-wider flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-[#8B5E3C]">
                tune
              </span>
              Filter Analytics Range
            </span>
          </div>

          {/* Quick Presets */}
          <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#FAF3E6] border border-[#E4D8C3] rounded-lg text-center">
            {["Today", "Yesterday", "Last 7D", "Custom"].map((preset) => {
              const isActive = selectedPreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handlePresetSelect(preset)}
                  className={`py-1.5 text-xs transition-all rounded cursor-pointer ${
                    isActive
                      ? "font-bold text-[#FFFFFF] bg-[#5C3D26] shadow-sm"
                      : "font-semibold text-[#7A6A5A] hover:bg-[#FFFDF8]"
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          {/* Date Input Displays */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="custom-range-from-input"
                className="text-[11px] font-bold text-[#7A6A5A] uppercase tracking-wider"
              >
                From Date
              </label>
              <div
                onClick={() => {
                  setPickingStep("start");
                  setSelectedPreset("Custom");
                  try {
                    const d = dashboardDateFromIso(tempFrom);
                    setViewYear(d.getFullYear());
                    setViewMonth(d.getMonth());
                  } catch {
                    // keep view
                  }
                }}
                className={`h-9 px-2.5 rounded-lg bg-[#FAF3E6] border flex items-center gap-1.5 transition-colors ${
                  pickingStep === "start" ? "border-[#8B5E3C] ring-1 ring-[#8B5E3C]/20" : "border-[#E4D8C3]"
                }`}
              >
                <span className="material-symbols-outlined text-[16px] text-[#7A6A5A] shrink-0">
                  calendar_month
                </span>
                <input
                  id="custom-range-from-input"
                  type="text"
                  inputMode="numeric"
                  aria-label="From Date"
                  placeholder="DD/MM/YYYY"
                  value={fromInputText}
                  onFocus={(e) => {
                    e.currentTarget.select();
                    setPickingStep("start");
                    setSelectedPreset("Custom");
                    try {
                      const d = dashboardDateFromIso(tempFrom);
                      setViewYear(d.getFullYear());
                      setViewMonth(d.getMonth());
                    } catch {
                      // keep view
                    }
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setFromInputText(nextVal);
                    syncBoundaryFromText("start", nextVal, false);
                  }}
                  onBlur={() => syncBoundaryFromText("start", fromInputText, true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      syncBoundaryFromText("start", fromInputText, true);
                    }
                  }}
                  className="w-full min-w-0 border-0 bg-transparent text-xs font-semibold text-[#3B2A1E] placeholder:text-[#A39587] !outline-none focus:!outline-none focus-visible:!outline-none !ring-0 tabular-nums"
                  style={{ fontFamily: "'JetBrains Mono', monospace", outline: "0px none transparent", boxShadow: "none" }}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="custom-range-to-input"
                className="text-[11px] font-bold text-[#7A6A5A] uppercase tracking-wider"
              >
                To Date
              </label>
              <div
                onClick={() => {
                  setPickingStep("end");
                  setSelectedPreset("Custom");
                  try {
                    const d = dashboardDateFromIso(tempTo);
                    setViewYear(d.getFullYear());
                    setViewMonth(d.getMonth());
                  } catch {
                    // keep view
                  }
                }}
                className={`h-9 px-2.5 rounded-lg bg-[#FAF3E6] border flex items-center gap-1.5 transition-colors ${
                  pickingStep === "end" ? "border-[#8B5E3C] ring-1 ring-[#8B5E3C]/20" : "border-[#E4D8C3]"
                }`}
              >
                <span className="material-symbols-outlined text-[16px] text-[#7A6A5A] shrink-0">
                  calendar_month
                </span>
                <input
                  id="custom-range-to-input"
                  type="text"
                  inputMode="numeric"
                  aria-label="To Date"
                  placeholder="DD/MM/YYYY"
                  value={toInputText}
                  onFocus={(e) => {
                    e.currentTarget.select();
                    setPickingStep("end");
                    setSelectedPreset("Custom");
                    try {
                      const d = dashboardDateFromIso(tempTo);
                      setViewYear(d.getFullYear());
                      setViewMonth(d.getMonth());
                    } catch {
                      // keep view
                    }
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setToInputText(nextVal);
                    syncBoundaryFromText("end", nextVal, false);
                  }}
                  onBlur={() => syncBoundaryFromText("end", toInputText, true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      syncBoundaryFromText("end", toInputText, true);
                    }
                  }}
                  className="w-full min-w-0 border-0 bg-transparent text-xs font-semibold text-[#3B2A1E] placeholder:text-[#A39587] !outline-none focus:!outline-none focus-visible:!outline-none !ring-0 tabular-nums"
                  style={{ fontFamily: "'JetBrains Mono', monospace", outline: "0px none transparent", boxShadow: "none" }}
                />
              </div>
            </div>
          </div>

          {/* Calendar Navigator */}
          <div className="flex flex-col gap-2 pt-2">
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => {
                  if (viewMonth === 0) {
                    setViewMonth(11);
                    setViewYear((y) => y - 1);
                  } else {
                    setViewMonth((m) => m - 1);
                  }
                }}
                className="w-7 h-7 rounded hover:bg-[#FAF3E6] flex items-center justify-center text-[#7A6A5A] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">
                  chevron_left
                </span>
              </button>
              <span className="text-sm font-bold text-[#3B2A1E]">
                {new Intl.DateTimeFormat("en-US", {
                  month: "long",
                  year: "numeric",
                }).format(new Date(viewYear, viewMonth, 1))}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (viewMonth === 11) {
                    setViewMonth(0);
                    setViewYear((y) => y + 1);
                  } else {
                    setViewMonth((m) => m + 1);
                  }
                }}
                className="w-7 h-7 rounded hover:bg-[#FAF3E6] flex items-center justify-center text-[#7A6A5A] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">
                  chevron_right
                </span>
              </button>
            </div>

            {/* Day Headers */}
            <div className="grid grid-cols-7 text-center text-[11px] font-bold text-[#7A6A5A]">
              <span>Su</span>
              <span>Mo</span>
              <span>Tu</span>
              <span>We</span>
              <span>Th</span>
              <span>Fr</span>
              <span>Sa</span>
            </div>

            {/* Calendar Days */}
            <div
              className="grid grid-cols-7 gap-y-1 text-center text-xs items-center"
              style={{ fontFamily: "'JetBrains Mono', monospace" }}
            >
              {calendarGrid.map((item, idx) => {
                const isStart = item.iso === tempFrom;
                const isEnd = item.iso === tempTo;
                const isSingle = isStart && isEnd;
                const inRange = tempFrom < item.iso && item.iso < tempTo;

                let cellClass =
                  "py-1 text-[#7A6A5A] hover:bg-[#FAF3E6] rounded cursor-pointer transition-colors";
                if (isSingle) {
                  cellClass =
                    "py-1 bg-[#5C3D26] text-[#FFFFFF] font-bold rounded-md shadow-sm cursor-pointer";
                } else if (isStart) {
                  cellClass =
                    "py-1 bg-[#5C3D26] text-[#FFFFFF] font-bold rounded-l-md shadow-sm cursor-pointer";
                } else if (isEnd) {
                  cellClass =
                    "py-1 bg-[#5C3D26] text-[#FFFFFF] font-bold rounded-r-md shadow-sm cursor-pointer";
                } else if (inRange) {
                  cellClass =
                    "py-1 bg-[#FAF3E6] text-[#3B2A1E] font-semibold cursor-pointer";
                } else if (item.isMuted) {
                  cellClass =
                    "py-1 text-[#7A6A5A]/40 hover:bg-[#FAF3E6]/60 rounded cursor-pointer";
                }

                return (
                  <button
                    key={`${item.iso}-${idx}`}
                    type="button"
                    onClick={() => handleCellClick(item.iso)}
                    className={cellClass}
                  >
                    {item.day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Popover Actions */}
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              id="closeDatePopover"
              onClick={() => setDatePopoverOpen(false)}
              className="px-3 py-2 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3] text-[#7A6A5A] text-xs font-semibold hover:bg-[#E4D8C3]/30 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              id="applyDateBtn"
              onClick={handleApplyRange}
              className="flex-1 py-2 rounded-lg bg-[#5C3D26] hover:bg-[#3B2A1E] text-[#FFFFFF] text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">
                check
              </span>
              Apply Range ({rangeDaysCount} {rangeDaysCount === 1 ? "Day" : "Days"})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
