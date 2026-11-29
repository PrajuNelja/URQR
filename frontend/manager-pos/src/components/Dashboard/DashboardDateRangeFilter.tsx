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

  // Sync staged dates with active route dates when popover opens or route from/to change
  useEffect(() => {
    if (datePopoverOpen) {
      setTempFrom(from);
      setTempTo(to);
      setPickingStep("start");
      try {
        const d = dashboardDateFromIso(from);
        setViewYear(d.getFullYear());
        setViewMonth(d.getMonth());
      } catch {
        // keep view
      }
    }
  }, [datePopoverOpen, from, to]);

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

  const handleCellClick = (iso: string) => {
    if (pickingStep === "start") {
      setTempFrom(iso);
      setTempTo(iso);
      setPickingStep("end");
      setSelectedPreset("Custom");
    } else {
      if (iso < tempFrom) {
        setTempFrom(iso);
        setTempTo(tempFrom);
      } else {
        setTempTo(iso);
      }
      setPickingStep("start");
      setSelectedPreset("Custom");
    }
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
    onApply(tempFrom, tempTo);
    setDatePopoverOpen(false);
  };

  const formatDisplayDate = (iso: string) => {
    try {
      const d = dashboardDateFromIso(iso);
      return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(d);
    } catch {
      return iso;
    }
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
        onClick={() => setDatePopoverOpen((prev) => !prev)}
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
          className="absolute top-full left-0 mt-2 w-96 p-5 bg-[#FFFDF8] rounded-xl shadow-2xl z-50 flex flex-col gap-4 border border-[#E4D8C3]"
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
              <span className="text-[11px] font-bold text-[#7A6A5A] uppercase tracking-wider">
                From Date
              </span>
              <div className="h-9 px-2.5 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3] flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#7A6A5A]">
                  calendar_month
                </span>
                <span
                  className="text-xs font-semibold text-[#3B2A1E]"
                  style={{ fontFamily: "'JetBrains Mono', monospace" }}
                >
                  {formatDisplayDate(tempFrom)}
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-[#7A6A5A] uppercase tracking-wider">
                To Date
              </span>
              <div className="h-9 px-2.5 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3] flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#7A6A5A]">
                  calendar_month
                </span>
                <span
                  className="text-xs font-semibold text-[#3B2A1E]"
                  style={{ fontFamily: "'JetBrains Mono', monospace" }}
                >
                  {formatDisplayDate(tempTo)}
                </span>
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
