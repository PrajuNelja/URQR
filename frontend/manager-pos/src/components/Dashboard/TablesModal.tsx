import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { Check, Copy, ExternalLink, Plus, Printer, QrCode, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { PopupModal } from "../PopupModal/PopupModal";
import { Button } from "../Buttons/Button";
import { useAuthStore } from "../../lib/authStore";
import { useHotelProfile } from "../../lib/useHotelProfile";
import {
  createTable,
  getTables,
  toggleTableStatus,
  type DiningTable,
} from "../../lib/tablesApi";

export interface TablesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULT_CUSTOMER_WEB_ORIGIN =
  import.meta.env.VITE_CUSTOMER_WEB_ORIGIN || "http://localhost:5174";
const DEFAULT_BRIDGE_WS_URL =
  import.meta.env.VITE_BRIDGE_WS_URL || "ws://localhost:9101/ws";

function extractErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string; error?: string } | undefined;
    if (typeof data?.message === "string" && data.message.trim()) {
      return data.message;
    }
    if (err.response?.status === 409) {
      return "A table with that code already exists.";
    }
    if (err.response?.status === 403) {
      return "Only managers can create or modify dining tables.";
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

function buildCustomerTableQrUrl(
  table: DiningTable,
  hotelCode: string,
): string {
  const baseOrigin = DEFAULT_CUSTOMER_WEB_ORIGIN.replace(/\/+$/, "");
  let candidateUrl: string;
  if (table.qrUrl && /^https?:\/\//i.test(table.qrUrl)) {
    candidateUrl = table.qrUrl;
  } else if (table.qrUrl && table.qrUrl.startsWith("/")) {
    candidateUrl = `${baseOrigin}${table.qrUrl}`;
  } else {
    const cleanHotel = encodeURIComponent(hotelCode || "GRANDHORIZON");
    const cleanTable = encodeURIComponent(table.tableCode);
    candidateUrl = `${baseOrigin}/h/${cleanHotel}/t/${cleanTable}`;
  }

  if (table.qrToken && !/[?&]qr_token=/.test(candidateUrl)) {
    const separator = candidateUrl.includes("?") ? "&" : "?";
    return `${candidateUrl}${separator}qr_token=${encodeURIComponent(table.qrToken)}`;
  }
  return candidateUrl;
}

async function sendTableQrToBridge(payload: {
  scheme: string;
  host: string;
  hotelCode: string;
  tableCode: string;
  qrToken?: string;
  hotelName: string;
  tableLabel: string;
}): Promise<{ success: boolean; message: string }> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: WebSocket | null = null;

    const done = (result: { success: boolean; message: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // Ignore close errors after completion
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      done({
        success: false,
        message: "URQR Bridge timed out on :9101. Check that urqr-bridge is running.",
      });
    }, 4500);

    try {
      socket = new WebSocket(DEFAULT_BRIDGE_WS_URL);
    } catch {
      done({
        success: false,
        message: "Cannot connect to URQR Bridge on ws://localhost:9101.",
      });
      return;
    }

    socket.onopen = () => {
      try {
        socket?.send(
          JSON.stringify({
            action: "table_qr",
            ...payload,
          }),
        );
      } catch {
        done({
          success: false,
          message: "Failed to dispatch QR print command to bridge.",
        });
      }
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as {
          event?: string;
          success?: boolean;
          status?: string;
          message?: string;
        };
        // Ignore initial handshake status banner and wait for print command response
        if (parsed.event === "printer_status") {
          return;
        }
        if (typeof parsed.success === "boolean") {
          done({
            success: parsed.success,
            message:
              parsed.message ||
              (parsed.success
                ? "Table QR sticker sent to printer."
                : "Printer failed to print Table QR sticker."),
          });
        }
      } catch {
        // Ignore non-JSON frames
      }
    };

    socket.onerror = () => {
      done({
        success: false,
        message: "URQR Bridge offline on ws://localhost:9101. Start urqr-bridge and retry.",
      });
    };
  });
}

export function TablesModal({ isOpen, onClose }: TablesModalProps) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId) ?? "GRANDHORIZON";
  const { hotelName } = useHotelProfile();

  const [tableCode, setTableCode] = useState("");
  const [label, setLabel] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [printFeedback, setPrintFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [printingTableId, setPrintingTableId] = useState<string | null>(null);
  const [stickerPreviewOpen, setStickerPreviewOpen] = useState(false);

  const tablesQuery = useQuery({
    queryKey: ["pos", "tables", tenantId],
    enabled: isOpen,
    queryFn: ({ signal }) => getTables(signal),
  });

  const tables = useMemo(() => tablesQuery.data ?? [], [tablesQuery.data]);
  const selectedTable = useMemo(() => {
    if (tables.length === 0) return null;
    return tables.find((t) => t.id === selectedTableId) ?? tables[0];
  }, [tables, selectedTableId]);

  const selectedQrUrl = useMemo(
    () => (selectedTable ? buildCustomerTableQrUrl(selectedTable, tenantId) : ""),
    [selectedTable, tenantId],
  );

  const createMutation = useMutation({
    mutationFn: () => createTable({ tableCode, label }),
    onSuccess: (created) => {
      setTableCode("");
      setLabel("");
      setFormError(null);
      setSelectedTableId(created.id);
      void queryClient.invalidateQueries({ queryKey: ["pos", "tables", tenantId] });
    },
    onError: (err) => {
      setFormError(extractErrorMessage(err, "Unable to create dining table."));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      toggleTableStatus(id, active),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["pos", "tables", tenantId] });
    },
    onError: (err) => {
      setPrintFeedback({
        kind: "error",
        text: extractErrorMessage(err, "Unable to update table status."),
      });
    },
  });

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!tableCode.trim() || !label.trim()) {
      setFormError("Enter both Table Code (e.g. T05) and Table Label.");
      return;
    }
    createMutation.mutate();
  };

  const handleCopyUrl = async (table: DiningTable) => {
    const url = buildCustomerTableQrUrl(table, tenantId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(table.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === table.id ? null : prev)), 2000);
    } catch {
      setPrintFeedback({
        kind: "error",
        text: "Clipboard access denied. Copy the QR link from the preview panel.",
      });
    }
  };

  const handlePrintQr = async (table: DiningTable) => {
    setPrintingTableId(table.id);
    setPrintFeedback(null);
    const fullUrl = buildCustomerTableQrUrl(table, tenantId);

    let scheme = "http";
    let host = "localhost:5174";
    let extractedToken = table.qrToken ?? undefined;
    try {
      const parsed = new URL(fullUrl);
      scheme = parsed.protocol.replace(":", "") || "http";
      host = parsed.host || host;
      extractedToken =
        extractedToken ?? (parsed.searchParams.get("qr_token") || undefined);
    } catch {
      // Fallback to default local customer-web host
    }

    const result = await sendTableQrToBridge({
      scheme,
      host,
      hotelCode: tenantId,
      tableCode: table.tableCode,
      qrToken: extractedToken,
      hotelName,
      tableLabel: `Table ${table.tableCode} • Scan to Order`,
    });

    setPrintingTableId(null);
    setPrintFeedback({
      kind: result.success ? "success" : "error",
      text: result.message,
    });
  };

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title="Tables & Customer QR Stickers"
      headerMeta={
        <span className="rounded-full border border-[#E4D8C3] bg-[#FAF3E6] px-2.5 py-0.5 text-xs font-semibold text-[#5C3D26]">
          QR Bridge :9101
        </span>
      }
      size="xl"
    >
      <div
        data-testid="tables-modal"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-1"
      >
        {/* Left Column: Add Table Form + Table Directory */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <form
            onSubmit={handleCreateSubmit}
            autoComplete="off"
            className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6]/75 p-3.5 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C3D26]">
                Add Dining Table
              </h3>
              <button
                type="button"
                onClick={() => void tablesQuery.refetch()}
                aria-label="Refresh tables"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B5E3C] hover:text-[#5C3D26] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="table-code-input"
                  className="text-[11px] font-semibold text-[#5E5042]"
                >
                  Table Code
                </label>
                <input
                  id="table-code-input"
                  data-testid="table-code-input"
                  type="text"
                  maxLength={32}
                  value={tableCode}
                  onChange={(e) => setTableCode(e.target.value.toUpperCase())}
                  placeholder="e.g., T05"
                  className="h-10 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] px-3 text-sm font-mono font-semibold text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="table-label-input"
                  className="text-[11px] font-semibold text-[#5E5042]"
                >
                  Table Label
                </label>
                <input
                  id="table-label-input"
                  data-testid="table-label-input"
                  type="text"
                  maxLength={64}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g., Window Table 5"
                  className="h-10 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] px-3 text-sm text-[#3B2A1E] focus:border-[#8B5E3C] focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  fullWidth
                  isLoading={createMutation.isPending}
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  data-testid="create-table-btn"
                  className="h-10"
                >
                  Add Table
                </Button>
              </div>
            </div>

            {formError && (
              <p
                role="alert"
                data-testid="tables-form-error"
                className="text-xs font-semibold text-[#B91C1C]"
              >
                {formError}
              </p>
            )}
          </form>

          {/* Existing Tables List */}
          <div className="rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[#FAF3E6] border-b border-[#E4D8C3] flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#5C3D26]">
                Configured Tables ({tables.length})
              </span>
            </div>

            {tablesQuery.isPending ? (
              <div className="p-4 text-xs text-[#7A6A5A]">Loading tables...</div>
            ) : tablesQuery.isError ? (
              <div className="p-4 text-xs font-semibold text-[#B91C1C]">
                {extractErrorMessage(tablesQuery.error, "Failed to load tables.")}
              </div>
            ) : tables.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#7A6A5A]">
                No dining tables configured yet. Add your first table above.
              </div>
            ) : (
              <ul className="divide-y divide-[#E4D8C3] max-h-[340px] overflow-y-auto">
                {tables.map((table) => {
                  const isSelected = selectedTable?.id === table.id;
                  const isToggling =
                    toggleMutation.isPending &&
                    toggleMutation.variables?.id === table.id;
                  return (
                    <li
                      key={table.id}
                      data-testid={`table-row-${table.tableCode}`}
                      className={`p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 transition-colors ${
                        isSelected ? "bg-[#FAF3E6]/70" : "hover:bg-[#FAF3E6]/40"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedTableId(table.id)}
                        className="flex-1 min-w-0 text-left flex items-center gap-2.5 cursor-pointer"
                      >
                        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] font-mono text-xs font-bold text-[#5C3D26]">
                          {table.tableCode}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#3B2A1E] truncate">
                            {table.label}
                          </p>
                          <p className="text-[11px] font-mono text-[#7A6A5A] truncate">
                            /h/{tenantId}/t/{table.tableCode}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid={`toggle-table-${table.tableCode}`}
                          aria-pressed={table.active}
                          disabled={isToggling}
                          onClick={() =>
                            toggleMutation.mutate({
                              id: table.id,
                              active: !table.active,
                            })
                          }
                          className={`min-h-[34px] px-2.5 rounded-full border text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                            table.active
                              ? "bg-[#EEF3E8] border-[#3F6B3A]/30 text-[#3F6B3A]"
                              : "bg-[#F3EFE8] border-[#D9CDB8] text-[#5E5042]"
                          }`}
                        >
                          {table.active ? "Active" : "Inactive"}
                        </button>

                        <button
                          type="button"
                          data-testid={`preview-qr-${table.tableCode}`}
                          onClick={() => setSelectedTableId(table.id)}
                          aria-label={`Preview QR for ${table.tableCode}`}
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#5C3D26] hover:bg-[#FAF3E6] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>QR</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right Column: Live QR Preview + Copy + Bridge Print */}
        <div className="lg:col-span-5 flex flex-col gap-3 rounded-xl border border-[#E4D8C3] bg-[#FAF3E6]/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C3D26]">
              QR Sticker Preview
            </h3>
            {selectedTable && (
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${
                  selectedTable.active
                    ? "bg-[#EEF3E8] border-[#3F6B3A]/25 text-[#3F6B3A]"
                    : "bg-[#FEE2E2] border-[#B91C1C]/25 text-[#B91C1C]"
                }`}
              >
                {selectedTable.active ? "QR Enabled" : "QR Disabled"}
              </span>
            )}
          </div>

          {selectedTable ? (
            <div
              data-testid="qr-preview-card"
              className="rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-4 flex flex-col items-center text-center gap-3 shadow-sm"
            >
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#8B5E3C]">
                {hotelName}
              </p>
              <p className="text-base font-bold text-[#3B2A1E]">
                {selectedTable.label} ({selectedTable.tableCode})
              </p>

              <div
                aria-label={`QR preview matrix for ${selectedTable.tableCode}`}
                className="p-3 rounded-xl border border-[#E4D8C3] bg-white"
              >
                <QRCodeSVG
                  value={selectedQrUrl}
                  size={147}
                  level="M"
                  fgColor="#3B2A1E"
                  bgColor="#FFFFFF"
                  role="img"
                  aria-label={`QR code for table ${selectedTable.tableCode}`}
                />
              </div>

              <a
                href={selectedQrUrl}
                target="_blank"
                rel="noreferrer"
                data-testid="qr-preview-url"
                className="inline-flex items-center gap-1 max-w-full text-[11px] font-mono text-[#5C3D26] hover:underline break-all"
              >
                <span>{selectedQrUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              </a>

              <div className="grid grid-cols-2 gap-2 w-full pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyUrl(selectedTable)}
                  leftIcon={
                    copiedId === selectedTable.id ? (
                      <Check className="w-3.5 h-3.5 text-[#3F6B3A]" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )
                  }
                >
                  {copiedId === selectedTable.id ? "Copied" : "Copy Link"}
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  data-testid="print-qr-btn"
                  isLoading={printingTableId === selectedTable.id}
                  onClick={() => void handlePrintQr(selectedTable)}
                  leftIcon={<Printer className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  Print QR
                </Button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                fullWidth
                data-testid="print-sticker-preview-btn"
                onClick={() => setStickerPreviewOpen((prev) => !prev)}
                leftIcon={<QrCode className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {stickerPreviewOpen
                  ? "Hide Printable Sticker"
                  : "Printable Sticker Preview"}
              </Button>

              {stickerPreviewOpen && (
                <div
                  data-testid="qr-printable-sticker-modal"
                  className="w-full rounded-xl border-2 border-dashed border-[#8B5E3C]/50 bg-white p-4 flex flex-col items-center gap-2 text-center"
                >
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#8B5E3C]">
                    {hotelName}
                  </p>
                  <p className="text-sm font-bold text-[#3B2A1E]">
                    {selectedTable.label} · {selectedTable.tableCode}
                  </p>
                  <QRCodeSVG
                    value={selectedQrUrl}
                    size={168}
                    level="M"
                    fgColor="#3B2A1E"
                    bgColor="#FFFFFF"
                    role="img"
                    aria-label={`Printable QR sticker for ${selectedTable.tableCode}`}
                  />
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5E5042]">
                    Scan to view menu &amp; order
                  </p>
                  <p
                    data-testid="qr-printable-sticker-url"
                    className="text-[10px] font-mono text-[#7A6A5A] break-all"
                  >
                    {selectedQrUrl}
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    data-testid="trigger-browser-print-btn"
                    onClick={() => {
                      if (typeof window !== "undefined" && typeof window.print === "function") {
                        window.print();
                      }
                    }}
                    leftIcon={<Printer className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    Print Sticker Sheet
                  </Button>
                </div>
              )}

              {printFeedback && (
                <p
                  role="status"
                  data-testid="qr-print-feedback"
                  className={`w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    printFeedback.kind === "success"
                      ? "bg-[#EEF3E8] text-[#3F6B3A]"
                      : "bg-[#FEE2E2] text-[#B91C1C]"
                  }`}
                >
                  {printFeedback.text}
                </p>
              )}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center rounded-xl border border-dashed border-[#E4D8C3] bg-[#FFFDF8] p-6 text-center text-xs text-[#7A6A5A]">
              Select a table from the left list to preview or print its QR sticker.
            </div>
          )}
        </div>
      </div>
    </PopupModal>
  );
}
