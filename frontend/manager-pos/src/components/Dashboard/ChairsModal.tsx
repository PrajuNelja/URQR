import { useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Printer, QrCode, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { PopupModal } from "../PopupModal/PopupModal";
import { Button } from "../Buttons/Button";
import { ChairQrPreviewCard } from "./ChairQrPreviewCard";
import { useAuthStore } from "../../lib/authStore";
import {
  CHAIR_LIST_KEY,
  CHAIR_WAITERS_KEY,
  HOTEL_CHAIR_CODE_KEY,
  LIVE_CHAIRS_KEY,
  assignChair,
  assignChairRange,
  createChairsBulk,
  extractChairApiErrorMessage,
  getChairWaiters,
  getChairs,
  getChairQr,
  getHotelChairCode,
  getLiveChairs,
  rotateChairQr,
  setChairStatus,
  setHotelChairCode,
} from "../../lib/chairsApi";
import type { ChairResponse } from "../../pages/Table_Management/Types/chairs";
import { CHAIR_CODE_REGEX } from "../../pages/Table_Management/Types/chairs";

export interface ChairsModalProps {
  isOpen: boolean;
  initialChairCode?: string | null;
  onClose: () => void;
}

const DEFAULT_CUSTOMER_WEB_ORIGIN =
  import.meta.env.VITE_CUSTOMER_WEB_ORIGIN || "http://localhost:5174";
const SECTIONS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function toAbsoluteQrUrl(qrUrl: string): string {
  if (/^https?:\/\//i.test(qrUrl)) return qrUrl;
  const base = DEFAULT_CUSTOMER_WEB_ORIGIN.replace(/\/+$/, "");
  return qrUrl.startsWith("/") ? `${base}${qrUrl}` : `${base}/${qrUrl}`;
}

export function ChairsModal({
  isOpen,
  initialChairCode = null,
  onClose,
}: ChairsModalProps) {
  const queryClient = useQueryClient();
  const role = useAuthStore((s) => s.user?.role ?? "");
  const isManager = role.toUpperCase().includes("MANAGER");

  const [section, setSection] = useState("A");
  const [firstNumber, setFirstNumber] = useState("1");
  const [lastNumber, setLastNumber] = useState("5");
  const [hotelCodeInput, setHotelCodeInput] = useState("");
  const [fromChairCode, setFromChairCode] = useState("");
  const [toChairCode, setToChairCode] = useState("");
  const [rangeWaiterId, setRangeWaiterId] = useState("");
  const [selectedChairCode, setSelectedChairCode] = useState<string | null>(
    initialChairCode,
  );
  const [qrUrlsByCode, setQrUrlsByCode] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const [prevInitialChairCode, setPrevInitialChairCode] = useState(initialChairCode);

  if (isOpen !== prevOpen || initialChairCode !== prevInitialChairCode) {
    setPrevOpen(isOpen);
    setPrevInitialChairCode(initialChairCode);
    if (isOpen) {
      setSelectedChairCode(initialChairCode);
      setFeedback(null);
    }
  }

  const hotelChairCodeQuery = useQuery({
    queryKey: HOTEL_CHAIR_CODE_KEY,
    enabled: isOpen && isManager,
    queryFn: ({ signal }) => getHotelChairCode(signal),
  });

  const chairsQuery = useQuery({
    queryKey: CHAIR_LIST_KEY,
    enabled: isOpen && isManager,
    queryFn: ({ signal }) => getChairs(signal),
  });

  const waitersQuery = useQuery({
    queryKey: CHAIR_WAITERS_KEY,
    enabled: isOpen && isManager,
    queryFn: ({ signal }) => getChairWaiters(signal),
  });

  const liveChairsQuery = useQuery({
    queryKey: LIVE_CHAIRS_KEY,
    enabled: isOpen && isManager,
    queryFn: ({ signal }) => getLiveChairs(signal),
    refetchInterval: 10_000,
  });

  const invalidateChairQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: CHAIR_LIST_KEY }),
      queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
    ]);
  };

  const setHotelCodeMutation = useMutation({
    mutationFn: () => setHotelChairCode(hotelCodeInput),
    onSuccess: async (code) => {
      setHotelCodeInput("");
      setFeedback({
        kind: "success",
        text: `Hotel chair prefix set to ${code}. You can now create chairs.`,
      });
      await queryClient.invalidateQueries({ queryKey: HOTEL_CHAIR_CODE_KEY });
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to set hotel chair code."),
      });
    },
  });

  const bulkCreateMutation = useMutation({
    mutationFn: () =>
      createChairsBulk({
        section,
        firstNumber: Number(firstNumber),
        lastNumber: Number(lastNumber),
      }),
    onSuccess: async (created) => {
      const nextQrs: Record<string, string> = {};
      for (const chair of created) {
        if (chair.qrUrl) nextQrs[chair.chairCode] = chair.qrUrl;
      }
      if (Object.keys(nextQrs).length > 0) {
        setQrUrlsByCode((prev) => ({ ...prev, ...nextQrs }));
        setSelectedChairCode(created[0]?.chairCode ?? null);
      }
      setFeedback({
        kind: "success",
        text: `Created ${created.length} chair(s) in section ${section}.`,
      });
      await invalidateChairQueries();
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to create chairs."),
      });
    },
  });

  const assignRangeMutation = useMutation({
    mutationFn: () =>
      assignChairRange({
        fromChairCode,
        toChairCode,
        waiterId: rangeWaiterId || null,
      }),
    onSuccess: async (updated) => {
      setFeedback({
        kind: "success",
        text: `Updated waiter assignment for ${updated.length} chair(s).`,
      });
      await invalidateChairQueries();
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to assign chair range."),
      });
    },
  });

  const assignOneMutation = useMutation({
    mutationFn: ({
      chairCode,
      waiterId,
    }: {
      chairCode: string;
      waiterId: string | null;
    }) => assignChair(chairCode, waiterId),
    onSuccess: async (updated) => {
      setFeedback({
        kind: "success",
        text: updated.assignedWaiterId
          ? `Assigned ${updated.chairCode}.`
          : `Cleared assignment on ${updated.chairCode}.`,
      });
      await invalidateChairQueries();
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to assign chair."),
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({
      chairCode,
      active,
    }: {
      chairCode: string;
      active: boolean;
    }) => setChairStatus(chairCode, active),
    onSuccess: async (updated) => {
      setFeedback({
        kind: "success",
        text: `${updated.chairCode} is now ${updated.active ? "Active" : "Inactive"}.`,
      });
      await invalidateChairQueries();
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to update chair status."),
      });
    },
  });

  const viewQrMutation = useMutation({
    mutationFn: (chairCode: string) => getChairQr(chairCode),
    onSuccess: (loaded) => {
      if (loaded.qrUrl) {
        setQrUrlsByCode((prev) => ({
          ...prev,
          [loaded.chairCode]: loaded.qrUrl!,
        }));
      }
      setSelectedChairCode(loaded.chairCode);
      setFeedback(null);
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to load chair QR."),
      });
    },
  });

  const rotateQrMutation = useMutation({
    mutationFn: (chairCode: string) => rotateChairQr(chairCode),
    onSuccess: async (updated) => {
      if (updated.qrUrl) {
        setQrUrlsByCode((prev) => ({
          ...prev,
          [updated.chairCode]: updated.qrUrl!,
        }));
      }
      setSelectedChairCode(updated.chairCode);
      setFeedback({
        kind: "success",
        text: `Rotated QR code for ${updated.chairCode}.`,
      });
      await invalidateChairQueries();
    },
    onError: (err) => {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to rotate chair QR."),
      });
    },
  });

  const [isPrintingAllQrs, setIsPrintingAllQrs] = useState(false);
  const [printableChairs, setPrintableChairs] = useState<
    Array<{ chairCode: string; absoluteQrUrl: string }>
  >([]);
  const printSheetRef = useRef<HTMLDivElement | null>(null);

  const chairs = useMemo(() => chairsQuery.data ?? [], [chairsQuery.data]);
  const waiters = useMemo(() => waitersQuery.data ?? [], [waitersQuery.data]);
  const occupiedChairCodes = useMemo(
    () =>
      new Set(
        (liveChairsQuery.data ?? [])
          .filter((c) => c.floorState !== "FREE" || Boolean(c.activeOrderId))
          .map((c) => c.chairCode.trim().toUpperCase()),
      ),
    [liveChairsQuery.data],
  );
  const hotelChairCode = hotelChairCodeQuery.data ?? null;
  const assignedCount = useMemo(
    () => chairs.filter((c) => Boolean(c.assignedWaiterId)).length,
    [chairs],
  );
  const selectedQrUrl = selectedChairCode
    ? qrUrlsByCode[selectedChairCode] ??
      chairs.find((c) => c.chairCode === selectedChairCode)?.qrUrl ??
      null
    : null;

  const handlePrintAllActiveQrs = async () => {
    const activeChairs = chairs.filter((c) => c.active);
    if (activeChairs.length === 0) {
      setFeedback({
        kind: "error",
        text: "No active chairs available to print.",
      });
      return;
    }
    setFeedback(null);
    setIsPrintingAllQrs(true);
    try {
      const nextMap: Record<string, string> = { ...qrUrlsByCode };
      for (const chair of activeChairs) {
        if (!nextMap[chair.chairCode]) {
          if (chair.qrUrl) {
            nextMap[chair.chairCode] = chair.qrUrl;
          } else {
            const loaded = await getChairQr(chair.chairCode);
            if (loaded.qrUrl) {
              nextMap[chair.chairCode] = loaded.qrUrl;
            }
          }
        }
      }
      setQrUrlsByCode(nextMap);
      const list = activeChairs
        .map((c) => {
          const raw = nextMap[c.chairCode];
          return raw
            ? { chairCode: c.chairCode, absoluteQrUrl: toAbsoluteQrUrl(raw) }
            : null;
        })
        .filter((x): x is { chairCode: string; absoluteQrUrl: string } => Boolean(x));
      if (list.length === 0) {
        setFeedback({
          kind: "error",
          text: "Could not prepare QR URLs for active chairs.",
        });
        return;
      }
      setPrintableChairs(list);
      window.setTimeout(() => {
        const sheetEl = printSheetRef.current;
        const win = window.open("", "_blank", "width=900,height=700");
        if (!win || !sheetEl) {
          setFeedback({
            kind: "error",
            text: "Popup blocked. Allow popups for this site to print/save Chair QR PDF.",
          });
          return;
        }
        win.document.write(`<!doctype html>
<html>
<head>
  <title>URQR — Chair QR Codes</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #2B1F17; margin: 0; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #2B1F17; padding-bottom: 8px; margin-bottom: 14px; }
    .hdr h1 { font-size: 16px; margin: 0; }
    .hdr span { font-size: 11px; color: #6B7280; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; }
    .card { border: 1px solid #D5C5AA; border-radius: 12px; padding: 14px; text-align: center; break-inside: avoid; }
    .code { font-size: 18px; font-weight: 800; margin-bottom: 8px; }
    .url { font-size: 9px; color: #6B7280; word-break: break-all; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="hdr">
    <h1>URQR — Active Chair QR Codes</h1>
    <span>Scan to Order • ${list.length} Chairs</span>
  </div>
  ${sheetEl.innerHTML}
</body>
</html>`);
        win.document.close();
        win.focus();
        win.print();
      }, 60);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: extractChairApiErrorMessage(err, "Failed to prepare Chair QR sheet."),
      });
    } finally {
      setIsPrintingAllQrs(false);
    }
  };

  const handleBulkSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!hotelChairCode) {
      setFeedback({
        kind: "error",
        text: "Set your 3-letter Hotel Chair Prefix first (Step 1 above), then click Create Chairs.",
      });
      return;
    }
    const firstNum = Number.parseInt(firstNumber.trim(), 10);
    const lastNum = Number.parseInt(lastNumber.trim(), 10);
    if (!Number.isInteger(firstNum) || !Number.isInteger(lastNum) || firstNum < 1 || lastNum < 1) {
      setFeedback({
        kind: "error",
        text: "Enter valid positive numbers for First # and Last # (e.g., 1 to 5).",
      });
      return;
    }
    if (lastNum < firstNum) {
      setFeedback({
        kind: "error",
        text: "Last # must be greater than or equal to First #.",
      });
      return;
    }
    if (lastNum - firstNum + 1 > 500) {
      setFeedback({
        kind: "error",
        text: "Cannot create more than 500 chairs at once.",
      });
      return;
    }
    bulkCreateMutation.mutate();
  };

  const handleRangeSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmedFrom = fromChairCode.trim().toUpperCase();
    const trimmedTo = toChairCode.trim().toUpperCase();
    const sampleFrom = hotelChairCode ? `${hotelChairCode}A1` : "GRHA1";
    const sampleTo = hotelChairCode ? `${hotelChairCode}A5` : "GRHA5";

    if (!trimmedFrom || !trimmedTo) {
      setFeedback({
        kind: "error",
        text: `Please enter both From Code and To Code (e.g. ${sampleFrom} to ${sampleTo}).`,
      });
      return;
    }

    if (
      !CHAIR_CODE_REGEX.test(trimmedFrom) ||
      !CHAIR_CODE_REGEX.test(trimmedTo)
    ) {
      setFeedback({
        kind: "error",
        text: `Enter valid chair codes like ${sampleFrom} and ${sampleTo}.`,
      });
      return;
    }

    const fromPrefix = trimmedFrom.slice(0, 4);
    const toPrefix = trimmedTo.slice(0, 4);
    const fromNum = Number.parseInt(trimmedFrom.slice(4), 10);
    const toNum = Number.parseInt(trimmedTo.slice(4), 10);
    if (fromPrefix === toPrefix && fromNum > toNum) {
      setFeedback({
        kind: "error",
        text: `From Code (${trimmedFrom}) must be less than or equal to To Code (${trimmedTo}).`,
      });
      return;
    }

    assignRangeMutation.mutate();
  };

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title="Manage Chairs"
      size="xl"
      className="!max-w-[1080px]"
    >
      <div className="p-1 text-[#3B2A1E] dark:text-[#F5EEE0]">
        {!isManager ? (
          <p className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6] p-4 text-xs font-semibold text-[#7A6A5A]">
            Only managers can create chairs, assign waiters, or rotate chair QR codes.
          </p>
        ) : (
          <div className="space-y-4">
            {feedback && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  feedback.kind === "success"
                    ? "border-[#C5E2C8] bg-[#EBF5EC] text-[#2F6B3B]"
                    : "border-[#F2C9C6] bg-[#FDF1F0] text-[#B91C1C]"
                }`}
              >
                {feedback.text}
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_348px] gap-6 items-stretch lg:min-h-[560px]">
              <div className="flex flex-col gap-5 min-w-0 lg:h-0 lg:min-h-full">
              {!hotelChairCode && !hotelChairCodeQuery.isPending && (
                <section
                  aria-label="Set Hotel Chair Prefix"
                  className="shrink-0 rounded-xl border border-[#E0B973] bg-[#FFF8EA] p-4 space-y-2.5"
                >
                  <div>
                    <h3 className="text-sm font-bold text-[#3B2A1E]">
                      Step 1: Set Hotel Chair Prefix (One-Time Setup)
                    </h3>
                    <p className="text-xs text-[#7A6A5A] mt-0.5">
                      Save a 3-letter hotel code (e.g., GRH or URQ) once before creating chairs.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      autoComplete="off"
                      maxLength={3}
                      value={hotelCodeInput}
                      onChange={(e) => setHotelCodeInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                      placeholder="e.g., GRH"
                      aria-label="Hotel 3-letter chair code"
                      className="h-10 w-28 rounded-lg border border-[#D5C5AA] bg-white px-3 text-sm font-mono font-bold uppercase text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none"
                    />
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={!/^[A-Z]{3}$/.test(hotelCodeInput.trim()) || setHotelCodeMutation.isPending}
                      isLoading={setHotelCodeMutation.isPending}
                      onClick={() => {
                        setFeedback(null);
                        setHotelCodeMutation.mutate();
                      }}
                      className="!h-10 !rounded-lg !bg-[#5C3D26] hover:!bg-[#4A301D]"
                    >
                      Save Chair Code
                    </Button>
                  </div>
                </section>
              )}
              {/* Bulk Create Chairs Card */}
            <section className="shrink-0 rounded-xl border border-[#E4D8C3] bg-[#FAF3E6] p-5">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-bold text-[#3B2A1E]">
                  Bulk Create Chairs
                </h3>
              </div>
              <form
                onSubmit={handleBulkSubmit}
                autoComplete="off"
                className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_164px] gap-4 items-end"
              >
                <label className="flex flex-col gap-2 min-w-0">
                  <span className="text-[13px] font-semibold text-[#3B2A1E]">
                    Section
                  </span>
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    aria-label="Chair section"
                    className="h-[44px] w-full rounded-lg border border-[#D5C5AA] bg-white px-3.5 py-2 text-sm font-medium text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none cursor-pointer"
                  >
                    {SECTIONS.map((letter) => (
                      <option key={letter} value={letter}>
                        {letter}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-2 min-w-0">
                  <span className="text-[13px] font-semibold text-[#3B2A1E]">
                    First #
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={firstNumber}
                    onFocus={() => {
                      if (/^0+$/.test(firstNumber.trim())) {
                        setFirstNumber("");
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (/^\d{0,5}$/.test(val)) {
                        setFirstNumber(val);
                      }
                    }}
                    placeholder="e.g., 1"
                    className="h-[44px] w-full rounded-lg border border-[#D5C5AA] bg-white px-3.5 text-sm font-medium text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-2 min-w-0">
                  <span className="text-[13px] font-semibold text-[#3B2A1E]">
                    Last #
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={lastNumber}
                    onFocus={() => {
                      if (/^0+$/.test(lastNumber.trim())) {
                        setLastNumber("");
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (/^\d{0,5}$/.test(val)) {
                        setLastNumber(val);
                      }
                    }}
                    placeholder="e.g., 20"
                    className="h-[44px] w-full rounded-lg border border-[#D5C5AA] bg-white px-3.5 text-sm font-medium text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none"
                  />
                </label>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={bulkCreateMutation.isPending}
                  isLoading={bulkCreateMutation.isPending}
                  leftIcon={<Plus size={16} aria-hidden="true" />}
                  className="col-span-2 sm:col-span-1 !h-[44px] !w-full !rounded-lg !bg-[#5C3D26] hover:!bg-[#4A301D] !text-sm !font-semibold"
                >
                  Create Chairs
                </Button>
              </form>
            </section>

            {/* Assign Chair Range to Waiter Card */}
            <section className="shrink-0 rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-5">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-bold text-[#3B2A1E]">
                  Assign Chair Range to Waiter
                </h3>
              </div>
              <form
                onSubmit={handleRangeSubmit}
                autoComplete="off"
                className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(140px,1.35fr)_148px] gap-4 items-end"
              >
                <label className="flex flex-col gap-2 min-w-0">
                  <span className="text-[13px] font-semibold text-[#3B2A1E]">
                    From Code
                  </span>
                  <input
                    type="text"
                    value={fromChairCode}
                    onChange={(e) => setFromChairCode(e.target.value.toUpperCase())}
                    placeholder={hotelChairCode ? `${hotelChairCode}A1` : "From"}
                    className="h-[44px] w-full rounded-lg border border-[#D5C5AA] bg-white px-3.5 text-sm font-medium text-[#3B2A1E] placeholder:text-[#A69784] focus:border-[#8B5E3C] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-2 min-w-0">
                  <span className="text-[13px] font-semibold text-[#3B2A1E]">
                    To Code
                  </span>
                  <input
                    type="text"
                    value={toChairCode}
                    onChange={(e) => setToChairCode(e.target.value.toUpperCase())}
                    placeholder={hotelChairCode ? `${hotelChairCode}A5` : "To"}
                    className="h-[44px] w-full rounded-lg border border-[#D5C5AA] bg-white px-3.5 text-sm font-medium text-[#3B2A1E] placeholder:text-[#A69784] focus:border-[#8B5E3C] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-2 min-w-0">
                  <span className="text-[13px] font-semibold text-[#3B2A1E]">
                    Waiter
                  </span>
                  <select
                    value={rangeWaiterId}
                    onChange={(e) => setRangeWaiterId(e.target.value)}
                    aria-label="Range waiter"
                    className="h-[44px] w-full rounded-lg border border-[#D5C5AA] bg-white px-3.5 py-2 text-sm font-medium text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none cursor-pointer"
                  >
                    <option value="">Unassign</option>
                    {waiters.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.username}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  isLoading={assignRangeMutation.isPending}
                  className="col-span-2 sm:col-span-1 !h-[44px] !w-full !rounded-lg !border-[#D5C5AA] !bg-[#FAF3E6] hover:!bg-[#F5EEE0] !text-[#3B2A1E] !text-sm !font-semibold"
                >
                  Apply Range
                </Button>
              </form>
            </section>

            {/* Chairs List Card (scrolls only inside chairs list) */}
            <section className="flex flex-col min-h-0 flex-1 rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] overflow-hidden">
              <div className="shrink-0 px-[18px] py-3 bg-[#FAF3E6] border-b border-[#E4D8C3] flex items-center justify-between gap-3">
                <span className="text-[12.5px] font-bold uppercase tracking-wider text-[#3B2A1E]">
                  CHAIRS ({chairs.length})
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-medium text-[#7A6A5A]">
                    {assignedCount} assigned
                  </span>
                  {chairs.some((c) => c.active) && (
                    <button
                      type="button"
                      data-testid="chairs-print-all-qrs-btn"
                      disabled={isPrintingAllQrs}
                      onClick={() => void handlePrintAllActiveQrs()}
                      className="h-8.5 rounded-lg border border-[#D5C5AA] bg-[#FFFDF8] px-3.5 text-xs font-bold text-[#3B2A1E] hover:bg-[#F3E9D8] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-2xs"
                    >
                      <Printer size={14} aria-hidden="true" />
                      <span>{isPrintingAllQrs ? "Preparing..." : "Print All QRs"}</span>
                    </button>
                  )}
                </div>
              </div>

              {chairsQuery.isPending ? (
                <div className="p-6 text-center text-xs text-[#7A6A5A]">
                  Loading chairs...
                </div>
              ) : chairs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#7A6A5A]">
                  No chairs configured yet. Create chairs above (ensure hotel 3-letter chair code is set).
                </div>
              ) : (
                <ul className="divide-y divide-[#E4D8C3] overflow-y-auto max-h-[280px] lg:max-h-none lg:flex-1 lg:min-h-0">
                  {chairs.map((chair: ChairResponse) => {
                    const isFocused = selectedChairCode === chair.chairCode;
                    const isOccupied =
                      chair.active &&
                      occupiedChairCodes.has(chair.chairCode.trim().toUpperCase());
                    return (
                      <li
                        key={chair.id}
                        onClick={() => setSelectedChairCode(chair.chairCode)}
                        className={`px-5 py-3.5 grid grid-cols-1 sm:grid-cols-[152px_minmax(0,1fr)_128px] gap-4 items-center transition-colors cursor-pointer hover:bg-[#FCF9F2] ${
                          isFocused
                            ? "bg-[#F8F0E2] border-l-[3px] border-l-[#5C3D26]"
                            : ""
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-sm font-bold text-[#3B2A1E] tabular-nums min-w-[54px]">
                            {chair.chairCode}
                          </span>
                          <button
                            type="button"
                            data-testid={`chair-status-toggle-${chair.chairCode}`}
                            disabled={statusMutation.isPending || isOccupied}
                            title={
                              isOccupied
                                ? "Occupied chair cannot be made inactive until vacated"
                                : chair.active
                                  ? "Mark chair inactive"
                                  : "Mark chair active"
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isOccupied) return;
                              statusMutation.mutate({
                                chairCode: chair.chairCode,
                                active: !chair.active,
                              });
                            }}
                            className={`inline-flex items-center justify-center h-6 px-2.5 rounded-full text-xs font-semibold border transition-opacity ${
                              isOccupied
                                ? "opacity-60 cursor-not-allowed"
                                : "cursor-pointer hover:opacity-85"
                            } ${
                              chair.active
                                ? "bg-[#EBF5EC] text-[#2F6B3B] border-[#C5E2C8]"
                                : "bg-[#F2ECE0] text-[#7A6A5A] border-[#D5C5AA]"
                            }`}
                          >
                            {chair.active ? "Active" : "Inactive"}
                          </button>
                        </div>

                        <select
                          aria-label={`Assign waiter for ${chair.chairCode}`}
                          disabled={!chair.active || assignOneMutation.isPending}
                          value={chair.assignedWaiterId ?? ""}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            assignOneMutation.mutate({
                              chairCode: chair.chairCode,
                              waiterId: e.target.value || null,
                            })
                          }
                          className="h-10 w-full rounded-lg border border-[#D5C5AA] bg-[#FFFDF8] px-3.5 py-2 text-[13px] font-medium text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none cursor-pointer disabled:opacity-60"
                        >
                          <option value="">Unassigned</option>
                          {waiters.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.username}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1.5 w-full">
                          <button
                            type="button"
                            data-testid={`chair-view-qr-${chair.chairCode}`}
                            disabled={viewQrMutation.isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              const cachedUrl = qrUrlsByCode[chair.chairCode] ?? chair.qrUrl;
                              if (cachedUrl) {
                                setQrUrlsByCode((prev) => ({
                                  ...prev,
                                  [chair.chairCode]: cachedUrl,
                                }));
                                setSelectedChairCode(chair.chairCode);
                                setFeedback(null);
                              } else {
                                viewQrMutation.mutate(chair.chairCode);
                              }
                            }}
                            className="h-9 flex-1 min-w-0 rounded-lg border border-[#D5C5AA] bg-[#FFFDF8] px-2.5 text-[13px] font-semibold text-[#3B2A1E] hover:bg-[#FAF3E6] hover:border-[#8B5E3C] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                          >
                            <QrCode size={14} className="shrink-0" aria-hidden="true" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`chair-rotate-qr-${chair.chairCode}`}
                            disabled={rotateQrMutation.isPending}
                            aria-label={`Rotate QR for ${chair.chairCode}`}
                            title="Rotate QR"
                            onClick={(e) => {
                              e.stopPropagation();
                              rotateQrMutation.mutate(chair.chairCode);
                            }}
                            className="h-9 w-9 shrink-0 rounded-lg border border-[#D5C5AA] bg-[#FFFDF8] text-[#5C3D26] hover:bg-[#FAF3E6] hover:border-[#8B5E3C] inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-60"
                          >
                            <RefreshCw
                              size={14}
                              className={
                                rotateQrMutation.isPending &&
                                rotateQrMutation.variables === chair.chairCode
                                  ? "animate-spin"
                                  : ""
                              }
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            </div>

            <div className="flex flex-col gap-3 min-w-0">
              {/* Prefix Banner */}
              <section
                aria-label="Hotel chair prefix"
                className="rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] px-4 py-3"
              >
                {hotelChairCodeQuery.isPending ? (
                  <p className="text-xs text-[#7A6A5A]">
                    Checking hotel chair code...
                  </p>
                ) : hotelChairCode ? (
                  <div className="inline-flex w-full items-center justify-between gap-2 text-xs font-semibold text-[#3B2A1E]">
                    <span>Hotel Chair Prefix</span>
                    <span className="inline-flex items-center justify-center rounded-md border border-[#D5C5AA] bg-[#FAF3E6] px-2.5 py-0.5 font-mono text-xs font-bold tracking-wider text-[#5C3D26]">
                      {hotelChairCode}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-[#7A6A5A]">
                    Complete Step 1 on the left to set your 3-letter hotel prefix.
                  </p>
                )}
              </section>

              <ChairQrPreviewCard
                chairCode={selectedChairCode}
                absoluteQrUrl={selectedQrUrl ? toAbsoluteQrUrl(selectedQrUrl) : null}
                hotelCode={hotelChairCode ?? ""}
                onFeedback={setFeedback}
              />
            </div>
          </div>
          </div>
        )}
      </div>
      <div className="hidden" aria-hidden="true">
        <div ref={printSheetRef} className="grid">
          {printableChairs.map((item) => (
            <div key={item.chairCode} className="card">
              <div className="code">Chair {item.chairCode}</div>
              <QRCodeSVG value={item.absoluteQrUrl} size={180} level="M" />
              <div className="url">{item.absoluteQrUrl}</div>
            </div>
          ))}
        </div>
      </div>
    </PopupModal>
  );
}
