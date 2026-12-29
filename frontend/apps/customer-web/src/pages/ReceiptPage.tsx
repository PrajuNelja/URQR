import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BadgeCheck, CheckCircle2, Clock, Download, Share2 } from "lucide-react";
import {
  ErrorRecoveryState,
  OrderTrackingSkeleton,
} from "../components/CustomerStates";
import { ThermalReceiptSheet } from "../components/ThermalReceiptSheet";
import {
  fetchChairSplitState,
  fetchPublicOrder,
  isCustomerApiError,
  type PublicOrderItemExtended,
  type PublicOrderTrackingExtended,
} from "../lib/customerApi";
import {
  formatINR,
  isOrderSettledPaid,
} from "../lib/money";
import { subscribeToPublicOrder } from "../lib/publicRealtimeClient";
import { customerQueryKeys } from "../lib/queryClient";
import { renderThermalReceiptPdfBlob } from "../lib/receiptImage";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

function parseSharedSiblings(
  raw: string | undefined,
  primaryOrderId: string,
): Array<{ orderId: string; token: string }> {
  if (!raw?.trim()) return [];
  const entries: Array<{ orderId: string; token: string }> = [];
  const seen = new Set<string>([primaryOrderId]);
  for (const part of raw.split(",")) {
    const sep = part.indexOf("~");
    if (sep <= 0) continue;
    const id = part.slice(0, sep).trim();
    const token = part.slice(sep + 1).trim();
    if (!id || !token || seen.has(id)) continue;
    seen.add(id);
    entries.push({ orderId: id, token });
  }
  return entries;
}

export interface ReceiptPageProps {
  orderId: string;
  searchToken?: string;
  isShared?: boolean;
  sharedSiblings?: string;
  shareIntentId?: string;
}

export function ReceiptPage({
  orderId,
  searchToken,
  isShared = false,
  sharedSiblings,
  shareIntentId,
}: ReceiptPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getTrackingTokenForOrder = useSessionStore(
    (state) => state.getTrackingTokenForOrder,
  );
  const getChairSessionToken = useSessionStore(
    (state) => state.getChairSessionToken,
  );
  const storedToken = getTrackingTokenForOrder(orderId);
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const storedHotelName = useSessionStore((state) => state.hotelName);
  const tableCode = useSessionStore((state) => state.tableCode);
  const qrToken = useSessionStore((state) => state.qrToken);
  const paymentMethod = useSessionStore((state) => state.selectedPaymentMethod);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const settledBillBatches = useSessionStore(
    (state) => state.settledBillBatches,
  );
  const pendingBillBatches = useSessionStore(
    (state) => state.pendingBillBatches,
  );
  const trackingToken = searchToken ?? storedToken ?? "";

  const [toast, setToast] = useState<string | null>(null);

  const { data: order, isLoading, isError, error, refetch } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: (query) => {
      const data = query.state.data;
      return isOrderSettledPaid(data) && Boolean(data?.paymentMethod || data?.paymentMode)
        ? false
        : 2500;
    },
  });

  const sharedSiblingEntries = useMemo(
    () => parseSharedSiblings(sharedSiblings, orderId),
    [sharedSiblings, orderId],
  );

  const siblingEntries = useMemo(() => {
    const byId = new Map<string, string>();
    const localIds =
      settledBillBatches[orderId] ?? pendingBillBatches[orderId] ?? [];
    for (const id of localIds) {
      if (!id || id === orderId) continue;
      const tok = getTrackingTokenForOrder(id) ?? "";
      if (tok) byId.set(id, tok);
    }
    for (const entry of sharedSiblingEntries) {
      if (!byId.has(entry.orderId)) {
        byId.set(entry.orderId, entry.token);
      }
    }
    return Array.from(byId.entries()).map(([id, tok]) => ({
      orderId: id,
      token: tok,
    }));
  }, [
    getTrackingTokenForOrder,
    orderId,
    pendingBillBatches,
    settledBillBatches,
    sharedSiblingEntries,
  ]);

  const siblingResults = useQueries({
    queries: siblingEntries.map(({ orderId: sibId, token: sibToken }) => {
      return {
        queryKey: customerQueryKeys.order(sibId, sibToken),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          fetchPublicOrder(sibId, sibToken, signal),
        enabled: Boolean(sibId && sibToken),
        staleTime: 0,
        refetchOnMount: "always" as const,
        refetchInterval: (query: { state: { data?: PublicOrderTrackingExtended } }) => {
          const sib = query.state.data;
          return isOrderSettledPaid(sib) &&
            Boolean(sib?.paymentMethod || sib?.paymentMode)
            ? false
            : 2500;
        },
      };
    }),
  });

  const isReceiptLoading =
    isLoading ||
    (siblingEntries.length > 0 && siblingResults.some((result) => result.isLoading));

  const combinedReceiptOrders = useMemo(() => {
    if (!order) return [];
    const seen = new Set<string>([order.orderId]);
    const list: PublicOrderTrackingExtended[] = [order];
    for (const res of siblingResults) {
      const sib = res.data;
      if (sib && !seen.has(sib.orderId) && sib.kitchenStatus !== "CANCELLED") {
        seen.add(sib.orderId);
        list.push(sib);
      }
    }
    return list;
  }, [order, siblingResults]);

  useEffect(() => {
    if (!orderId || !trackingToken) return;
    const unsubscribe = subscribeToPublicOrder({
      orderId,
      trackingToken,
      onStatusChange: (event) => {
        queryClient.setQueryData<PublicOrderTrackingExtended>(
          customerQueryKeys.order(orderId, trackingToken),
          (prev) =>
            prev
              ? {
                  ...prev,
                  ...(event.kitchenStatus ? { kitchenStatus: event.kitchenStatus } : {}),
                  ...(event.paymentStatus ? { paymentStatus: event.paymentStatus } : {}),
                  ...(event.paymentMode ? { paymentMode: event.paymentMode, paymentMethod: event.paymentMode } : {}),
                  ...(event.receiptNumber ? { receiptNumber: event.receiptNumber } : {}),
                  ...(event.settledBy ? { settledBy: event.settledBy } : {}),
                  updatedAt: event.updatedAt ?? prev.updatedAt,
                }
              : prev,
        );
        if (event.paymentStatus?.toUpperCase() === "PAID") {
          void queryClient.invalidateQueries({
            queryKey: customerQueryKeys.order(orderId, trackingToken),
          });
        }
      },
    });
    return () => {
      unsubscribe();
    };
  }, [orderId, queryClient, trackingToken]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const hotelName = order?.hotelName || storedHotelName || "Grand Horizon";
  const hotelAddress = order?.hotelAddress?.trim() || null;
  const hotelPhone = order?.hotelPhone?.trim() || null;
  const hotelGstin = order?.hotelGstin?.trim() || null;
  const receiptHeader =
    order?.receiptHeader?.trim() ||
    combinedReceiptOrders.map((o) => o.receiptHeader?.trim()).find(Boolean) ||
    null;
  const receiptFooter =
    order?.receiptFooter?.trim() ||
    combinedReceiptOrders.map((o) => o.receiptFooter?.trim()).find(Boolean) ||
    null;
  const displayTable = formatCustomerSeatLabel({
    hotelCode,
    tableCode,
    chairCode: order?.chairCode,
    tableLabel: order?.tableLabel,
  });
  const primaryOrderNumber = order?.orderNumber ?? orderId;
  const cleanCoreOrder = primaryOrderNumber.replace(/^ORD-/, "");
  const receiptOrderNumbers =
    combinedReceiptOrders.length > 1
      ? combinedReceiptOrders.map((o) => o.orderNumber)
      : [primaryOrderNumber];
  const formattedOrderNumbers = receiptOrderNumbers
    .map((num) => `#${num}`)
    .join(", ");
  const receiptNumber =
    order?.receiptNumber?.trim() ||
    combinedReceiptOrders
      .map((o) => o.receiptNumber?.trim())
      .find(Boolean) ||
    `RCP-${cleanCoreOrder}`;
  const rawServerBill =
    order?.billNumber?.trim() ||
    combinedReceiptOrders
      .map((o) => o.billNumber?.trim())
      .find(Boolean) ||
    "";
  const billNumber =
    rawServerBill && rawServerBill !== receiptNumber
      ? rawServerBill
      : `BILL-${cleanCoreOrder}`;
  const settledBy =
    order?.settledBy?.trim() ||
    combinedReceiptOrders
      .map((o) => o.settledBy?.trim())
      .find(Boolean) ||
    null;
  const receiptItems =
    (combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.flatMap((o) => o.items)
      : (order?.items ?? [])
    ).filter((item) => item.kitchenStatus !== "CANCELLED");
  const receiptSubtotalPaise =
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.reduce((sum, o) => sum + o.subtotalPaise, 0)
      : (order?.subtotalPaise ?? 0);
  const receiptDiscountPaise =
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.reduce((sum, o) => sum + (o.discountPaise ?? 0), 0)
      : (order?.discountPaise ?? 0);
  const receiptTaxPaise =
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.reduce((sum, o) => sum + o.taxPaise, 0)
      : (order?.taxPaise ?? 0);
  const receiptTotalPaise =
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.reduce((sum, o) => sum + o.totalPaise, 0)
      : (order?.totalPaise ?? 0);

  const serverModes = Array.from(
    new Set(
      [order, ...combinedReceiptOrders]
        .map(
          (entry) =>
            entry?.paymentMethod?.trim() || entry?.paymentMode?.trim() || "",
        )
        .filter(Boolean)
        .map((m) => m.toUpperCase()),
    ),
  );
  const isPaidBadgeVisible =
    isOrderSettledPaid(order) || settledOrderIds.includes(orderId);
  const rawMode =
    serverModes.length > 1
      ? "MIXED"
      : serverModes[0] || (isPaidBadgeVisible ? "" : paymentMethod);
  const resolvedMode =
    rawMode === "CASH"
      ? "Cash"
      : rawMode === "CARD"
        ? "Card"
        : rawMode === "MIXED"
          ? "Mixed"
          : rawMode || "Confirmed";
  const formattedTimestamp = (() => {
    const raw = order?.receiptCreatedAt ?? order?.paidAt ?? order?.createdAt;
    if (!raw) return new Date().toLocaleDateString("en-IN");
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw;
    return dt.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  })();
  const cgstPaise =
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.reduce(
          (sum, o) => sum + (o.cgstPaise ?? Math.round(o.taxPaise / 2)),
          0,
        )
      : 0;
  const rawSgstPaise =
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders.reduce((sum, o) => {
          const c = o.cgstPaise ?? Math.round(o.taxPaise / 2);
          return sum + (o.sgstPaise ?? o.taxPaise - c);
        }, 0)
      : 0;

  const effectiveChairCode =
    order?.chairCode?.trim() ||
    (hotelCode === CHAIR_ROUTE_SENTINEL && tableCode ? tableCode.trim() : "");
  const shouldLoadSplitState = Boolean(
    effectiveChairCode &&
      (shareIntentId ||
        order?.paymentStatus?.toUpperCase() === "PARTIAL" ||
        (order?.paidPaise ?? 0) > 0),
  );
  const splitStateQuery = useQuery({
    queryKey: ["public-chair-split", effectiveChairCode, "receipt", orderId],
    queryFn: () =>
      fetchChairSplitState({
        chairCode: effectiveChairCode,
        qrToken,
        chairSessionToken: effectiveChairCode
          ? getChairSessionToken(effectiveChairCode)
          : null,
        orderId,
        trackingToken: trackingToken || undefined,
      }),
    enabled: shouldLoadSplitState,
    retry: false,
    staleTime: 0,
  });

  const splitState = splitStateQuery.data ?? null;
  const settledSplitShares = useMemo(
    () =>
      (splitState?.shares ?? []).filter(
        (s) => s.status === "CAPTURED" || s.status === "CASH_CONFIRMED",
      ),
    [splitState],
  );
  const activeShare = useMemo(
    () =>
      shareIntentId
        ? (splitState?.shares ?? []).find((s) => s.intentId === shareIntentId) ??
          null
        : null,
    [shareIntentId, splitState],
  );
  const hasAnyUnpaidOrderStatus = combinedReceiptOrders.some(
    (entry) =>
      entry.kitchenStatus !== "CANCELLED" &&
      !isOrderSettledPaid(entry) &&
      !settledOrderIds.includes(entry.orderId),
  );
  const summedOrderPaidPaise = (
    combinedReceiptOrders.length > 0
      ? combinedReceiptOrders
      : order
        ? [order]
        : []
  ).reduce(
    (sum, o) =>
      sum +
      (isOrderSettledPaid(o)
        ? o.totalPaise
        : Math.max(0, o.paidPaise ?? 0)),
    0,
  );
  const effectivePaidFromStatus =
    isPaidBadgeVisible &&
    !hasAnyUnpaidOrderStatus &&
    (!splitState || splitState.remainingDuePaise <= 0)
      ? receiptTotalPaise
      : summedOrderPaidPaise;
  const chairPaidPaise = Math.min(
    receiptTotalPaise,
    Math.max(splitState?.paidPaise ?? 0, effectivePaidFromStatus),
  );
  const chairRemainingDuePaise = Math.max(0, receiptTotalPaise - chairPaidPaise);
  const isPartialChairReceipt =
    !activeShare && chairPaidPaise > 0 && chairRemainingDuePaise > 0;
  const hasAnyUnpaidOrder = combinedReceiptOrders.some(
    (entry) =>
      entry.kitchenStatus !== "CANCELLED" &&
      ((!isOrderSettledPaid(entry) && !settledOrderIds.includes(entry.orderId)) ||
        (entry.balanceDuePaise ?? 0) > 0),
  );
  const isBillCompletelyPaid =
    Boolean(order) &&
    !hasAnyUnpaidOrder &&
    chairRemainingDuePaise <= 0 &&
    (!splitState || splitState.remainingDuePaise <= 0) &&
    isPaidBadgeVisible;

  const activeShareUnitMatches = useMemo(() => {
    if (!activeShare || activeShare.splitMode !== "ITEM_UNIT" || !splitState) {
      return [];
    }
    return splitState.units.filter(
      (u) => u.claimedByIntentId === activeShare.intentId && u.claimStatus === "PAID",
    );
  }, [activeShare, splitState]);

  const effectiveItems: PublicOrderItemExtended[] = activeShare
    ? activeShareUnitMatches.length > 0
      ? activeShareUnitMatches.map((u) => ({
          id: `${u.orderItemId}-${u.unitIndex}`,
          menuItemId: u.menuItemId,
          name:
            u.addons.length > 0 ? `${u.name} (${u.addons.join(", ")})` : u.name,
          quantity: 1,
          unitPricePaise: Math.max(0, u.unitPreTaxPaise - u.unitDiscountPaise),
          lineTotalPaise: Math.max(0, u.unitPreTaxPaise - u.unitDiscountPaise),
          addons: u.addons,
        }))
      : [
          {
            id: activeShare.intentId,
            menuItemId: activeShare.intentId,
            name: `Chair ${effectiveChairCode || displayTable} Split Payment (Share ${activeShare.shareIndex}/${activeShare.totalShares})`,
            quantity: 1,
            unitPricePaise: activeShare.amountPaise,
            lineTotalPaise: activeShare.amountPaise,
            addons: [],
          },
        ]
    : receiptItems;
  const effectiveSubtotalPaise = activeShare
    ? activeShareUnitMatches.length > 0
      ? activeShareUnitMatches.reduce(
          (sum, u) => sum + Math.max(0, u.unitPreTaxPaise - u.unitDiscountPaise),
          0,
        )
      : activeShare.amountPaise
    : receiptSubtotalPaise;
  const effectiveDiscountPaise = activeShare
    ? activeShare.loyaltyAppliedPaise
    : receiptDiscountPaise;
  const effectiveCgstPaise = activeShare
    ? activeShareUnitMatches.length > 0
      ? activeShareUnitMatches.reduce((sum, u) => sum + u.unitCgstPaise, 0)
      : 0
    : cgstPaise;
  const effectiveSgstPaise = activeShare
    ? activeShareUnitMatches.length > 0
      ? activeShareUnitMatches.reduce((sum, u) => sum + u.unitSgstPaise, 0)
      : 0
    : rawSgstPaise;
  const effectiveTaxPaise = activeShare
    ? activeShareUnitMatches.length > 0
      ? activeShareUnitMatches.reduce(
          (sum, u) => sum + u.unitCgstPaise + u.unitSgstPaise + u.unitVatPaise,
          0,
        )
      : 0
    : receiptTaxPaise;
  const effectiveTotalPaise = activeShare
    ? activeShare.amountPaise
    : receiptTotalPaise;
  const effectiveBillNumber = activeShare
    ? `SPL-${activeShare.intentId.slice(-6).toUpperCase()}`
    : billNumber;
  const effectiveReceiptNumber = activeShare
    ? activeShare.intentId
    : receiptNumber;
  const effectivePaymentMode = activeShare
    ? activeShare.method === "CASH"
      ? "Cash"
      : activeShare.method === "CARD"
        ? "Card"
        : activeShare.method
    : resolvedMode;
  const effectiveIsPaid = activeShare
    ? activeShare.status === "CAPTURED" || activeShare.status === "CASH_CONFIRMED"
    : isPaidBadgeVisible;
  const effectiveShareLabel = activeShare
    ? `SPLIT SHARE #${activeShare.shareIndex} OF ${activeShare.totalShares}`
    : null;
  const effectiveShareNote = activeShare
    ? `Chair Bill ${formatINR(receiptTotalPaise)} · Paid This Share ${formatINR(activeShare.amountPaise)} · Remaining Due ${formatINR(chairRemainingDuePaise)}`
    : null;
  const effectivePaidSharesSummary =
    !activeShare && settledSplitShares.length > 0
      ? settledSplitShares.map((s) => ({
          label: `Share ${s.shareIndex}/${s.totalShares}`,
          method: s.method,
          amountPaise: s.amountPaise,
        }))
      : undefined;
  const sgstPaise = effectiveSgstPaise;

  const buildCurrentReceiptPdf = async () => {
    let latestOrder = order;
    if (orderId && trackingToken) {
      try {
        const refreshed = await refetch();
        if (refreshed.data) {
          latestOrder = refreshed.data;
        }
      } catch {
        // Fall back to already-loaded receipt data if offline or transient error
      }
    }
    const freshHotelName = latestOrder?.hotelName || hotelName;
    const freshHotelAddress = latestOrder?.hotelAddress?.trim() || hotelAddress;
    const freshHotelPhone = latestOrder?.hotelPhone?.trim() || hotelPhone;
    const freshHotelGstin = latestOrder?.hotelGstin?.trim() || hotelGstin;
    const freshReceiptHeader = latestOrder?.receiptHeader?.trim() || receiptHeader;
    const freshReceiptFooter = latestOrder?.receiptFooter?.trim() || receiptFooter;
    return renderThermalReceiptPdfBlob({
      hotelName: freshHotelName,
      hotelAddress: freshHotelAddress,
      hotelPhone: freshHotelPhone,
      hotelGstin: freshHotelGstin,
      receiptHeader: freshReceiptHeader,
      receiptFooter: freshReceiptFooter,
      receiptNumber: effectiveReceiptNumber,
      billNumber: effectiveBillNumber,
      orderNumber: formattedOrderNumbers.replace(/^#/, ""),
      orderNumbers: receiptOrderNumbers,
      displayTable,
      formattedTimestamp,
      paymentMode: effectivePaymentMode,
      settledBy,
      isPaid: effectiveIsPaid,
      items: effectiveItems,
      subtotalPaise: effectiveSubtotalPaise,
      discountPaise: effectiveDiscountPaise,
      cgstPaise: effectiveCgstPaise,
      sgstPaise,
      taxPaise: effectiveTaxPaise,
      totalPaise: effectiveTotalPaise,
      hasOrder: Boolean(latestOrder),
      paidPaise: !activeShare ? chairPaidPaise : activeShare.amountPaise,
      balanceDuePaise: chairRemainingDuePaise,
      shareLabel: effectiveShareLabel,
      shareNote: effectiveShareNote,
      paidShares: effectivePaidSharesSummary,
    });
  };

  const triggerPdfDownload = (pdfBlob: Blob, fileName: string): boolean => {
    if (
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      return false;
    }
    const objectUrl = URL.createObjectURL(pdfBlob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
    return true;
  };

  const receiptPdfFileName = `URQR-Receipt-${receiptNumber.replace(/[^A-Za-z0-9_-]+/g, "-")}.pdf`;

  const handleDownloadReceipt = async () => {
    const pdfBlob = await buildCurrentReceiptPdf();
    if (pdfBlob && triggerPdfDownload(pdfBlob, receiptPdfFileName)) {
      setToast("Receipt saved to device");
      return;
    }

    if (typeof window !== "undefined" && typeof window.print === "function") {
      try {
        window.print();
      } catch {
        // Ignore environments without print UI
      }
    }

    setToast("Receipt saved to device");
  };

  const handleShareReceipt = async () => {
    const pdfBlob = await buildCurrentReceiptPdf();
    if (pdfBlob) {
      const pdfFile =
        typeof File === "function"
          ? new File([pdfBlob], receiptPdfFileName, { type: "application/pdf" })
          : null;
      const canShareFiles =
        Boolean(pdfFile) &&
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        (typeof navigator.canShare !== "function" ||
          navigator.canShare({ files: [pdfFile!] }));

      if (canShareFiles && pdfFile) {
        try {
          await navigator.share({
            title: `${hotelName} Receipt #${receiptNumber}`,
            text: `Receipt #${receiptNumber} · ${formatINR(receiptTotalPaise)} (${isPaidBadgeVisible ? "PAID" : "PAY TO WAITER"})`,
            files: [pdfFile],
          });
          setToast("Receipt shared");
          return;
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === "AbortError") {
            return;
          }
        }
      }

      if (triggerPdfDownload(pdfBlob, receiptPdfFileName)) {
        setToast("Receipt PDF saved for sharing");
        return;
      }
    }

    if (typeof window !== "undefined" && typeof window.print === "function") {
      try {
        window.print();
      } catch {
        // Ignore environments without print UI
      }
    }
    setToast("Receipt PDF ready");
  };

  return (
    <div className="urqr-print-root urqr-print-shell h-dvh w-full overflow-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div className="urqr-print-shell relative mx-auto flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)]">
        <header className="urqr-print-hide z-20 flex shrink-0 items-center justify-between gap-2.5 bg-gradient-to-b from-[#8B5E3C] to-[#744D30] px-4 pb-3 pt-3 text-white">
          {!isShared ? (
            <Link
              to="/order/$orderId/confirmed"
              params={{ orderId }}
              search={trackingToken ? { token: trackingToken } : {}}
              aria-label="Back to Payment Confirmed"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <span className="h-8 w-8 shrink-0" aria-hidden="true" />
          )}
          <div className="flex min-w-0 flex-1 flex-col items-center px-1 text-center">
            <span className="max-w-full font-display text-[15px] font-semibold leading-tight text-white break-words">
              {hotelName}
            </span>
            <span className="max-w-full font-mono text-[11px] font-medium leading-tight text-[#FAF3E6]/90 break-words whitespace-normal">
              {displayTable} ·{" "}
              {receiptOrderNumbers.length > 1
                ? receiptOrderNumbers.map((n) => `#${n}`).join(", ")
                : `#${primaryOrderNumber}`}
            </span>
          </div>
          {effectiveIsPaid ? (
            <span
              data-testid="receipt-paid-badge"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#FAF3E6]"
            >
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PAID</span>
            </span>
          ) : isPartialChairReceipt ? (
            <span
              data-testid="receipt-paid-badge"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FEF3C7]/95 px-2.5 py-1 text-[11px] font-bold text-[#92400E]"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PARTIAL · PAID {formatINR(chairPaidPaise)}</span>
            </span>
          ) : (
            <span
              data-testid="receipt-paid-badge"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#FAF3E6]"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>UNPAID</span>
            </span>
          )}
        </header>

        {/* Scrollable Printer Slot + Rolling Thermal Paper inside <main> landmark */}
        <main
          id="main-content"
          tabIndex={-1}
          className="urqr-print-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain bg-[var(--urqr-bg)]"
        >
          <div className="urqr-print-backdrop bg-gradient-to-b from-[#744D30] via-[#5C3D26] to-[#F5EEE0] px-4 pb-2 pt-0.5">

          {!trackingToken ? (
            <div className="py-4">
              <ErrorRecoveryState
                title="Receipt session expired"
                message="Your order tracking link is missing or expired. Please scan the chair QR again."
                onRetry={
                  !isShared && hotelCode === CHAIR_ROUTE_SENTINEL && tableCode
                    ? () =>
                        void navigate({
                          to: "/c/$chairCode",
                          params: { chairCode: tableCode },
                          ...(qrToken ? { search: { t: qrToken } } : {}),
                        })
                    : !isShared && hotelCode && tableCode
                      ? () =>
                          void navigate({
                            to: "/h/$hotelCode/t/$tableCode",
                            params: { hotelCode, tableCode },
                          })
                      : undefined
                }
              />
            </div>
          ) : isReceiptLoading ? (
            <div className="py-4">
              <OrderTrackingSkeleton />
            </div>
          ) : isError ? (
            <div className="py-4">
              <ErrorRecoveryState
                title="Could not load receipt"
                message={
                  isCustomerApiError(error)
                    ? error.message
                    : "Please check your connection and try again."
                }
                onRetry={() => void refetch()}
              />
            </div>
          ) : !isBillCompletelyPaid ? (
            <div
              data-testid="receipt-unpaid-locked-card"
              className="mx-auto my-4 flex max-w-[360px] flex-col gap-3 rounded-[16px] border border-[#F3D9A4] bg-[#FFFDF8] p-4 text-center shadow-sm"
            >
              <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FEF6E7] text-[#B45309]">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-[#3B2A1E]">
                  Complete Full Payment to View Bill
                </h2>
                <p className="text-xs leading-relaxed text-[#6B5A4D]">
                  Your Official GST Bill &amp; Split Receipts unlock automatically once every order and remaining share on {displayTable} is settled.
                </p>
              </div>
              <div className="flex flex-col gap-1.5 rounded-xl border border-[#E4D8C3] bg-[#FAF3E6]/70 px-3 py-2.5 font-mono text-xs tabular-nums">
                <div className="flex items-center justify-between text-[#5C493A]">
                  <span>Chair Bill Total</span>
                  <span className="font-semibold">{formatINR(receiptTotalPaise)}</span>
                </div>
                {chairPaidPaise > 0 ? (
                  <div className="flex items-center justify-between font-bold text-[#15803D]">
                    <span>Paid So Far</span>
                    <span>−{formatINR(chairPaidPaise)}</span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between border-t border-dashed border-[#D9CDB8] pt-1 font-extrabold text-[#B45309]">
                  <span>Remaining Due</span>
                  <span>
                    {formatINR(
                      chairRemainingDuePaise > 0 ? chairRemainingDuePaise : receiptTotalPaise,
                    )}
                  </span>
                </div>
              </div>
              <Link
                to="/order/$orderId/payment"
                params={{ orderId }}
                search={
                  chairPaidPaise > 0
                    ? { token: trackingToken, split: "1" }
                    : { token: trackingToken }
                }
                data-testid="receipt-complete-payment-btn"
                className="inline-flex min-h-[42px] w-full items-center justify-center rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-bold text-white transition hover:bg-[var(--urqr-primary-active)]"
              >
                Pay Remaining{" "}
                {formatINR(
                  chairRemainingDuePaise > 0 ? chairRemainingDuePaise : receiptTotalPaise,
                )}
              </Link>
            </div>
          ) : (
            <>
              {(isPartialChairReceipt || (activeShare && settledSplitShares.length > 0) || settledSplitShares.length > 0) && trackingToken ? (
                <div
                  data-testid="receipt-split-switcher"
                  className="urqr-print-hide mx-auto mb-2.5 flex max-w-[360px] flex-wrap items-center justify-center gap-1.5 rounded-xl border border-[#E4D8C3] bg-white/95 px-2.5 py-2 text-[11px] shadow-xs"
                >
                  <Link
                    to="/order/$orderId/receipt"
                    params={{ orderId }}
                    search={{ token: trackingToken }}
                    className={`rounded-full px-2.5 py-1 font-bold transition ${
                      !activeShare
                        ? "bg-[#5C3D26] text-white"
                        : "border border-[#D9CDB8] bg-[#FAF3E6] text-[#3B2A1E]"
                    }`}
                  >
                    Full Chair ({formatINR(receiptTotalPaise)})
                  </Link>
                  {settledSplitShares.map((s) => (
                    <Link
                      key={s.intentId}
                      to="/order/$orderId/receipt"
                      params={{ orderId }}
                      search={{ token: trackingToken, share: s.intentId }}
                      className={`rounded-full px-2.5 py-1 font-bold transition ${
                        activeShare?.intentId === s.intentId
                          ? "bg-[#15803D] text-white"
                          : "border border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
                      }`}
                    >
                      Share #{s.shareIndex} Paid ({formatINR(s.amountPaise)})
                    </Link>
                  ))}
                  {chairRemainingDuePaise > 0 ? (
                    <Link
                      to="/order/$orderId/payment"
                      params={{ orderId }}
                      search={{ token: trackingToken, split: "1" }}
                      data-testid="receipt-pay-remaining-btn"
                      className="mt-1 inline-flex w-full items-center justify-center gap-1 rounded-full bg-[#5C3D26] px-3 py-1.5 text-[11.5px] font-bold text-white hover:bg-[#472F1D]"
                    >
                      Pay Remaining {formatINR(chairRemainingDuePaise)} Without Scanner
                    </Link>
                  ) : null}
                </div>
              ) : null}
              <ThermalReceiptSheet
                hotelName={hotelName}
                hotelAddress={hotelAddress}
                hotelPhone={hotelPhone}
                hotelGstin={hotelGstin}
                receiptHeader={receiptHeader}
                receiptFooter={receiptFooter}
                billNumber={effectiveBillNumber}
                formattedTimestamp={formattedTimestamp}
                displayTable={displayTable}
                orderNumber={primaryOrderNumber}
                orderNumbers={receiptOrderNumbers}
                items={effectiveItems}
                subtotalPaise={effectiveSubtotalPaise}
                discountPaise={effectiveDiscountPaise}
                cgstPaise={effectiveCgstPaise}
                sgstPaise={sgstPaise}
                taxPaise={effectiveTaxPaise}
                totalPaise={effectiveTotalPaise}
                hasOrder={Boolean(order)}
                paymentMode={effectivePaymentMode}
                settledBy={settledBy}
                isPaid={effectiveIsPaid}
                receiptNumber={effectiveReceiptNumber}
                paidPaise={!activeShare ? chairPaidPaise : activeShare.amountPaise}
                balanceDuePaise={chairRemainingDuePaise}
                shareLabel={effectiveShareLabel}
                shareNote={effectiveShareNote}
                paidShares={effectivePaidSharesSummary}
              />
            </>
          )}
          </div>

          {/* Action Toast */}
          <div className="urqr-print-hide flex flex-col items-center justify-center px-4 py-2">
            {toast ? (
              <div
                role="status"
                aria-live="polite"
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-success-bg)] px-3 py-1.5 text-[12px] font-medium leading-[16px] text-[var(--urqr-on-success-container)]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{toast}</span>
              </div>
            ) : null}
          </div>
        </main>

        {/* Bottom Download & Share Action Bar */}
        {isBillCompletelyPaid ? (
        <footer className="urqr-print-hide z-20 flex shrink-0 items-center gap-2.5 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          <button
            type="button"
            onClick={() => {
              void handleDownloadReceipt();
            }}
            className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2.5 text-[14px] font-semibold leading-[20px] text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
          >
            <Download className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
            <span>Download</span>
          </button>
          {!isShared ? (
            <button
              type="button"
              onClick={() => {
                void handleShareReceipt();
              }}
              className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-[14px] font-semibold leading-[20px] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Share</span>
            </button>
          ) : null}
        </footer>
        ) : null}
      </div>
    </div>
  );
}
