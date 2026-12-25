import { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from "lucide-react";
import {
  financeDateFromIso,
  financeDateToIso,
  formatFinanceCompactRange,
  resolveFinanceDatePreset,
  type FinanceDatePreset,
} from "./dateRange";

interface FinanceDateRangeFilterProps {
  from: string;
  to: string;
  todayIso?: string;
  onApply: (from: string, to: string) => void;
}

export function FinanceDateRangeFilter({
  from,
  to,
  todayIso,
  onApply,
}: FinanceDateRangeFilterProps) {
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<FinanceDatePreset>(() => {
    const todayRange = resolveFinanceDatePreset("Today", todayIso);
    if (from === todayRange.from && to === todayRange.to) return "Today";
    return "Custom";
  });
  const [tempFrom, setTempFrom] = useState(from);
  const [tempTo, setTempTo] = useState(to);
  const [pickingStep, setPickingStep] = useState<"start" | "end">("start");

  const [viewYear, setViewYear] = useState(() => {
    try {
      return financeDateFromIso(from).getFullYear();
    } catch {
      return new Date().getFullYear();
    }
  });
  const [viewMonth, setViewMonth] = useState(() => {
    try {
      return financeDateFromIso(from).getMonth();
    } catch {
      return new Date().getMonth();
    }
  });

  const dateFilterBtnRef = useRef<HTMLButtonElement>(null);
  const datePopoverRef = useRef<HTMLDivElement>(null);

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
    const startDayOfWeek = firstDay.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{
      day: number;
      iso: string;
      isMuted: boolean;
    }> = [];

    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const prevDate = new Date(viewYear, viewMonth - 1, d);
      cells.push({
        day: d,
        iso: financeDateToIso(prevDate),
        isMuted: true,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const currDate = new Date(viewYear, viewMonth, d);
      cells.push({
        day: d,
        iso: financeDateToIso(currDate),
        isMuted: false,
      });
    }

    const totalCells = cells.length > 35 ? 42 : 35;
    const remaining = totalCells - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const nextDate = new Date(viewYear, viewMonth + 1, d);
      cells.push({
        day: d,
        iso: financeDateToIso(nextDate),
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

  const toValidIso = (
    year: number,
    month: number,
    day: number,
  ): string | null => {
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
    return financeDateToIso(candidate);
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
      return toValidIso(
        Number(isoMatch[1]),
        Number(isoMatch[2]),
        Number(isoMatch[3]),
      );
    }

    const dmyFullMatch = /^(\d{1,2})[/.\s-](\d{1,2})[/.\s-](\d{4})$/.exec(
      trimmed,
    );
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
      const fb = financeDateFromIso(fallbackIso);
      baseYear = fb.getFullYear();
      baseMonth = fb.getMonth() + 1;
    } catch {
      // keep active calendar view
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

  const [fromInputText, setFromInputText] = useState(() =>
    formatInputDate(from),
  );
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

  const syncBoundaryFromText = (
    boundary: "start" | "end",
    raw: string,
    commitPartial: boolean,
  ) => {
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
      const target = financeDateFromIso(parsedIso);
      setViewYear(target.getFullYear());
      setViewMonth(target.getMonth());
    } catch {
      // keep current calendar view
    }
    return parsedIso;
  };

  const handlePresetSelect = (preset: FinanceDatePreset) => {
    setSelectedPreset(preset);
    if (preset === "Custom") {
      setPickingStep("start");
      return;
    }
    const resolved = resolveFinanceDatePreset(preset, todayIso);
    setTempFrom(resolved.from);
    setTempTo(resolved.to);
    setFromInputText(formatInputDate(resolved.from));
    setToInputText(formatInputDate(resolved.to));
    setPickingStep("start");
    try {
      const targetDate = financeDateFromIso(resolved.from);
      setViewYear(targetDate.getFullYear());
      setViewMonth(targetDate.getMonth());
    } catch {
      // keep view
    }
  };

  const handleApplyRange = () => {
    const resolvedFrom =
      parseTypedDate(fromInputText, tempFrom, true) ?? tempFrom;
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
      const fromDate = financeDateFromIso(tempFrom);
      const toDate = financeDateFromIso(tempTo);
      const diffTime = Math.abs(toDate.getTime() - fromDate.getTime());
      return Math.round(diffTime / 86_400_000) + 1;
    } catch {
      return 1;
    }
  }, [tempFrom, tempTo]);

  return (
    <div className="relative">
      <button
        ref={dateFilterBtnRef}
        type="button"
        data-testid="finance-date-range-btn"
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
              const d = financeDateFromIso(from);
              setViewYear(d.getFullYear());
              setViewMonth(d.getMonth());
            } catch {
              // keep view
            }
          }
          setDatePopoverOpen((prev) => !prev);
        }}
        className="h-9 px-3 bg-white border border-[var(--urqr-border-strong)] rounded-lg hover:bg-[var(--urqr-surface-alt)] transition-all flex items-center gap-2 text-[var(--urqr-text)] text-xs font-semibold cursor-pointer"
      >
        <Calendar
          className="w-4 h-4 text-[var(--urqr-primary)] shrink-0"
          aria-hidden="true"
        />
        <span>{selectedPreset !== "Custom" ? selectedPreset : "Custom Range"}</span>
        <span className="px-1.5 py-0.5 rounded bg-[var(--urqr-surface-alt)] border border-[var(--urqr-border)] font-mono text-[11px] text-[var(--urqr-text-secondary)]">
          {formatFinanceCompactRange({ from, to })}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--urqr-text-secondary)] transition-transform duration-200 ${
            datePopoverOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {datePopoverOpen && (
        <div
          ref={datePopoverRef}
          role="dialog"
          aria-label="Filter Analytics Range"
          data-testid="finance-date-range-popover"
          className="absolute top-full right-0 mt-2 w-96 max-w-[calc(100vw-32px)] p-5 bg-[var(--urqr-surface)] rounded-xl shadow-2xl z-50 flex flex-col gap-4 border border-[var(--urqr-border)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--urqr-text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
              <SlidersHorizontal
                className="w-4 h-4 text-[var(--urqr-primary)]"
                aria-hidden="true"
              />
              Filter Analytics Range
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 p-1 bg-[var(--urqr-surface-alt)] border border-[var(--urqr-border)] rounded-lg text-center">
            {(["Today", "Yesterday", "Last 7D", "Custom"] as const).map(
              (preset) => {
                const isActive = selectedPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    data-testid={`finance-preset-${preset.toLowerCase().replace(/\s+/g, "-")}`}
                    onClick={() => handlePresetSelect(preset)}
                    className={`py-1.5 text-xs transition-all rounded cursor-pointer ${
                      isActive
                        ? "font-bold text-white bg-[var(--urqr-primary)] shadow-sm"
                        : "font-semibold text-[var(--urqr-text-secondary)] hover:bg-white"
                    }`}
                  >
                    {preset}
                  </button>
                );
              },
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="finance-range-from-input"
                className="text-[11px] font-bold text-[var(--urqr-text-secondary)] uppercase tracking-wider"
              >
                From Date
              </label>
              <div
                onClick={() => {
                  setPickingStep("start");
                  setSelectedPreset("Custom");
                }}
                className={`h-9 px-2.5 rounded-lg bg-[var(--urqr-surface-alt)] border flex items-center gap-1.5 transition-colors ${
                  pickingStep === "start"
                    ? "border-[var(--urqr-primary)] ring-1 ring-[var(--urqr-primary)]/20"
                    : "border-[var(--urqr-border)]"
                }`}
              >
                <Calendar
                  className="w-3.5 h-3.5 text-[var(--urqr-text-secondary)] shrink-0"
                  aria-hidden="true"
                />
                <input
                  id="finance-range-from-input"
                  data-testid="finance-date-input"
                  type="text"
                  inputMode="numeric"
                  aria-label="From Date"
                  placeholder="DD/MM/YYYY"
                  value={fromInputText}
                  onFocus={(e) => {
                    e.currentTarget.select();
                    setPickingStep("start");
                    setSelectedPreset("Custom");
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setFromInputText(nextVal);
                    syncBoundaryFromText("start", nextVal, false);
                  }}
                  onBlur={() =>
                    syncBoundaryFromText("start", fromInputText, true)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      syncBoundaryFromText("start", fromInputText, true);
                    }
                  }}
                  className="w-full min-w-0 border-0 bg-transparent text-xs font-semibold font-mono text-[var(--urqr-text)] !outline-none focus:!outline-none focus-visible:!outline-none !ring-0 tabular-nums"
                  style={{ outline: "none", boxShadow: "none" }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="finance-range-to-input"
                className="text-[11px] font-bold text-[var(--urqr-text-secondary)] uppercase tracking-wider"
              >
                To Date
              </label>
              <div
                onClick={() => {
                  setPickingStep("end");
                  setSelectedPreset("Custom");
                }}
                className={`h-9 px-2.5 rounded-lg bg-[var(--urqr-surface-alt)] border flex items-center gap-1.5 transition-colors ${
                  pickingStep === "end"
                    ? "border-[var(--urqr-primary)] ring-1 ring-[var(--urqr-primary)]/20"
                    : "border-[var(--urqr-border)]"
                }`}
              >
                <Calendar
                  className="w-3.5 h-3.5 text-[var(--urqr-text-secondary)] shrink-0"
                  aria-hidden="true"
                />
                <input
                  id="finance-range-to-input"
                  data-testid="finance-to-date-input"
                  type="text"
                  inputMode="numeric"
                  aria-label="To Date"
                  placeholder="DD/MM/YYYY"
                  value={toInputText}
                  onFocus={(e) => {
                    e.currentTarget.select();
                    setPickingStep("end");
                    setSelectedPreset("Custom");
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
                  className="w-full min-w-0 border-0 bg-transparent text-xs font-semibold font-mono text-[var(--urqr-text)] !outline-none focus:!outline-none focus-visible:!outline-none !ring-0 tabular-nums"
                  style={{ outline: "none", boxShadow: "none" }}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => {
                  if (viewMonth === 0) {
                    setViewMonth(11);
                    setViewYear((y) => y - 1);
                  } else {
                    setViewMonth((m) => m - 1);
                  }
                }}
                className="w-7 h-7 rounded hover:bg-[var(--urqr-surface-alt)] flex items-center justify-center text-[var(--urqr-text-secondary)] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="text-sm font-bold text-[var(--urqr-text)]">
                {new Intl.DateTimeFormat("en-US", {
                  month: "long",
                  year: "numeric",
                }).format(new Date(viewYear, viewMonth, 1))}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => {
                  if (viewMonth === 11) {
                    setViewMonth(0);
                    setViewYear((y) => y + 1);
                  } else {
                    setViewMonth((m) => m + 1);
                  }
                }}
                className="w-7 h-7 rounded hover:bg-[var(--urqr-surface-alt)] flex items-center justify-center text-[var(--urqr-text-secondary)] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-7 text-center text-[11px] font-bold text-[var(--urqr-text-secondary)]">
              <span>Su</span>
              <span>Mo</span>
              <span>Tu</span>
              <span>We</span>
              <span>Th</span>
              <span>Fr</span>
              <span>Sa</span>
            </div>

            <div className="grid grid-cols-7 gap-y-1 text-center text-xs font-mono items-center">
              {calendarGrid.map((item, idx) => {
                const isStart = item.iso === tempFrom;
                const isEnd = item.iso === tempTo;
                const isSingle = isStart && isEnd;
                const inRange = tempFrom < item.iso && item.iso < tempTo;

                let cellClass =
                  "py-1 text-[var(--urqr-text-secondary)] hover:bg-[var(--urqr-surface-alt)] rounded cursor-pointer transition-colors";
                if (isSingle) {
                  cellClass =
                    "py-1 bg-[var(--urqr-primary)] text-white font-bold rounded-md shadow-sm cursor-pointer";
                } else if (isStart) {
                  cellClass =
                    "py-1 bg-[var(--urqr-primary)] text-white font-bold rounded-l-md shadow-sm cursor-pointer";
                } else if (isEnd) {
                  cellClass =
                    "py-1 bg-[var(--urqr-primary)] text-white font-bold rounded-r-md shadow-sm cursor-pointer";
                } else if (inRange) {
                  cellClass =
                    "py-1 bg-[var(--urqr-surface-alt)] text-[var(--urqr-text)] font-semibold cursor-pointer";
                } else if (item.isMuted) {
                  cellClass =
                    "py-1 text-[var(--urqr-text-muted)]/50 hover:bg-[var(--urqr-surface-alt)]/60 rounded cursor-pointer";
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

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDatePopoverOpen(false)}
              className="px-3 py-2 rounded-lg bg-[var(--urqr-surface-alt)] border border-[var(--urqr-border)] text-[var(--urqr-text-secondary)] text-xs font-semibold hover:bg-[var(--urqr-border)]/30 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="finance-apply-date-btn"
              onClick={handleApplyRange}
              className="flex-1 py-2 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow cursor-pointer"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              Apply Range ({rangeDaysCount}{" "}
              {rangeDaysCount === 1 ? "Day" : "Days"})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
