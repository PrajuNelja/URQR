import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, Printer, QrCode, RefreshCw, Upload, X } from "lucide-react";
import { KitchenStationSchema, type KitchenStation } from "@urqr/types";
import { UnselectedHotelPrompt } from "../components/UnselectedHotelPrompt";
import { useModalFocusTrap } from "../lib/useModalFocusTrap";
import {
  createMenuItem,
  createTable,
  fetchQrBatchStickers,
  formatAdminApiError,
  formatDeviceLastSeenAge,
  isDeviceStale,
  listAllMenuItems,
  listDevices,
  listMenuCategories,
  listTables,
  rotateTableQr,
  toggleMenuItemAvailability,
  toggleTableStatus,
  updateMenuItem,
} from "../lib/adminApi";
import { validateMenuCsv, type ParsedMenuCsvRow } from "../lib/menuCsv";
import { adminQueryKeys } from "../lib/queryClient";
import {
  buildBatchQrSvgSheet,
  buildQrMatrix,
  triggerFileDownload,
} from "../lib/qrSvg";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

const STATIONS = KitchenStationSchema.options;

export function OperationsPage() {
  const hotelId = useAdminAuthStore((s) => s.hotelId);
  const hotelName =
    useAdminAuthStore((s) => s.activeHotelName) || "Grand Horizon Hotel";
  if (!hotelId) {
    return (
      <div data-testid="layer4-operations-page" className="flex flex-col gap-6">
        <UnselectedHotelPrompt layerLabel="Layer 4 · Operations, Tables & Devices" />
      </div>
    );
  }
  return <OperationsPageContent key={hotelId} hotelId={hotelId} hotelName={hotelName} />;
}

function OperationsPageContent({
  hotelId,
  hotelName,
}: {
  hotelId: string;
  hotelName: string;
}) {
  const queryClient = useQueryClient();

  const categoriesQuery = useQuery({
    queryKey: adminQueryKeys.categories(hotelId),
    queryFn: listMenuCategories,
  });

  const menuQuery = useQuery({
    queryKey: adminQueryKeys.menuItems(hotelId),
    queryFn: listAllMenuItems,
  });

  const tablesQuery = useQuery({
    queryKey: adminQueryKeys.tables(hotelId),
    queryFn: listTables,
  });

  const devicesQuery = useQuery({
    queryKey: adminQueryKeys.devices(hotelId),
    queryFn: listDevices,
  });

  const [csvText, setCsvText] = useState(
    "CAT-1,Idli Sambar,90,2.5,2.5,HOT_KITCHEN",
  );
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [tableCode, setTableCode] = useState("");
  const [tableLabel, setTableLabel] = useState("");
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchExportNotice, setBatchExportNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const batchModalRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(batchModalOpen, batchModalRef, () => setBatchModalOpen(false));

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const qrBatchQuery = useQuery({
    queryKey: adminQueryKeys.qrBatch(hotelId),
    enabled: batchModalOpen,
    queryFn: () => fetchQrBatchStickers(),
  });

  const batchStickers = batchModalOpen ? (qrBatchQuery.data ?? null) : null;

  const knownCategoryIds = useMemo(
    () => new Set((categoriesQuery.data ?? []).map((cat) => cat.id)),
    [categoriesQuery.data],
  );

  const csvValidation = useMemo(
    () => validateMenuCsv(csvText, knownCategoryIds),
    [csvText, knownCategoryIds],
  );

  const toggle86Mutation = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) =>
      toggleMenuItemAvailability(id, available),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.menuItems(hotelId),
      });
    },
  });

  const updateStationMutation = useMutation({
    mutationFn: ({
      item,
      station,
    }: {
      item: NonNullable<typeof menuQuery.data>[number];
      station: KitchenStation;
    }) =>
      updateMenuItem(item.id, {
        categoryId: item.categoryId,
        name: item.name,
        price: item.price,
        discountPercent: item.discountPercent,
        cgstRate: item.cgstRate,
        sgstRate: item.sgstRate,
        vatRate: item.vatRate,
        kitchenStation: station,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.menuItems(hotelId),
      });
    },
  });

  const bulkCsvMutation = useMutation({
    mutationFn: async (rows: ParsedMenuCsvRow[]) => {
      let imported = 0;
      for (const row of rows) {
        await createMenuItem({
          categoryId: row.categoryId,
          name: row.name,
          price: row.price,
          cgstRate: row.cgstRate,
          sgstRate: row.sgstRate,
          vatRate: 0,
          kitchenStation: row.kitchenStation,
        });
        imported += 1;
      }
      return imported;
    },
    onSuccess: (count) => {
      setCsvNotice(`Imported ${count} menu item(s) successfully.`);
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.menuItems(hotelId),
      });
    },
    onError: () => {
      setCsvNotice("CSV import failed. Verify category IDs and item names.");
    },
  });

  const createTableMutation = useMutation({
    mutationFn: createTable,
    onSuccess: () => {
      setTableCode("");
      setTableLabel("");
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.tables(hotelId),
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.qrBatch(hotelId),
      });
    },
  });

  const rotateQrMutation = useMutation({
    mutationFn: rotateTableQr,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.tables(hotelId),
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.qrBatch(hotelId),
      });
    },
  });

  const toggleTableMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      toggleTableStatus(id, active),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.tables(hotelId),
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.qrBatch(hotelId),
      });
    },
  });

  const openBatchStickerSheet = () => {
    setBatchExportNotice(null);
    setBatchModalOpen(true);
    void queryClient.invalidateQueries({
      queryKey: adminQueryKeys.qrBatch(hotelId),
    });
  };

  const handleCsvFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void file.text().then((content) => setCsvText(content));
  };

  const handleCreateTableSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!tableCode.trim() || !tableLabel.trim()) return;
    createTableMutation.mutate({
      tableCode: tableCode.trim().toUpperCase(),
      label: tableLabel.trim(),
    });
  };

  const handleDownloadSvgSheet = () => {
    if (!batchStickers || batchStickers.length === 0) return;
    const svg = buildBatchQrSvgSheet(hotelName, batchStickers);
    triggerFileDownload(
      `urqr-qr-sheet-${hotelId.toLowerCase()}.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
    setBatchExportNotice(
      `Exported SVG sticker sheet for ${batchStickers.length} table(s).`,
    );
  };

  const handleExportPdfSheet = () => {
    if (!batchStickers || batchStickers.length === 0) return;
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
    setBatchExportNotice(
      `Prepared PDF print sheet for ${batchStickers.length} table(s).`,
    );
  };

  const menuItems = menuQuery.data ?? [];
  const tables = tablesQuery.data ?? [];
  const devices = devicesQuery.data ?? [];
  const queryError =
    menuQuery.error ?? tablesQuery.error ?? devicesQuery.error;

  return (
    <div data-testid="layer4-operations-page" className="flex flex-col gap-6">
      <header className="no-print">
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
          Layer 4 · Operations, Tables &amp; Devices
        </p>
        <h1 className="text-2xl font-bold text-[var(--urqr-text)]">
          Menu Bulk CSV / 86 Toggles, Table QR Batch &amp; Bridge Health
        </h1>
      </header>

      {queryError && (
        <div
          role="alert"
          data-testid="operations-query-error-banner"
          className="no-print rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-4 py-3 text-xs font-semibold text-[var(--urqr-error)]"
        >
          {formatAdminApiError(queryError, "Failed to load operations data.")}
        </div>
      )}

      {/* Menu Bulk CSV & 86 Toggles */}
      <section className="no-print rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-bold">{ADMIN_COPY.operations.menuTogglesImport}</h2>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--urqr-primary)] cursor-pointer">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{ADMIN_COPY.operations.loadCsv}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              data-testid="menu-csv-file-input"
              onChange={handleCsvFileUpload}
              className="sr-only"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <textarea
            rows={3}
            aria-label={ADMIN_COPY.operations.csvInputAria}
            data-testid="menu-csv-textarea"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={ADMIN_COPY.operations.csvPlaceholder}
            className="flex-1 rounded-lg border border-[var(--urqr-border-strong)] bg-white p-2.5 text-xs font-mono"
          />
          <button
            type="button"
            data-testid="import-menu-csv-btn"
            disabled={
              bulkCsvMutation.isPending ||
              csvValidation.errors.length > 0 ||
              csvValidation.validRows.length === 0
            }
            onClick={() => bulkCsvMutation.mutate(csvValidation.validRows)}
            className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] disabled:opacity-50 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            {bulkCsvMutation.isPending
              ? "Importing..."
              : `Import Menu CSV (${csvValidation.validRows.length})`}
          </button>
        </div>

        {/* Client-side row-by-row CSV validation preview */}
        <div
          data-testid="csv-validation-preview"
          className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 text-xs flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[var(--urqr-text)]">
              CSV Pre-Upload Validation: {csvValidation.validRows.length} valid row(s),{" "}
              {csvValidation.errors.length} error(s)
            </span>
            <span className="font-mono text-[11px] text-[var(--urqr-text-muted)]">
              Format: categoryId,name,price,cgstRate,sgstRate,kitchenStation
            </span>
          </div>

          {csvValidation.errors.length > 0 && (
            <ul
              role="alert"
              data-testid="csv-validation-errors"
              className="rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-3 py-2 text-[var(--urqr-error)] flex flex-col gap-1"
            >
              {csvValidation.errors.map((err) => (
                <li key={err.lineNumber} className="font-mono font-semibold">
                  Line {err.lineNumber}: {err.messages.join("; ")}
                </li>
              ))}
            </ul>
          )}

          {csvValidation.validRows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
                  <tr>
                    <th className="py-1 pr-2">{ADMIN_COPY.operations.line}</th>
                    <th className="py-1 pr-2">{ADMIN_COPY.operations.category}</th>
                    <th className="py-1 pr-2">{ADMIN_COPY.operations.name}</th>
                    <th className="py-1 pr-2">{ADMIN_COPY.operations.price}</th>
                    <th className="py-1 pr-2">{ADMIN_COPY.operations.gst}</th>
                    <th className="py-1">{ADMIN_COPY.operations.station}</th>
                  </tr>
                </thead>
                <tbody>
                  {csvValidation.validRows.slice(0, 5).map((row) => (
                    <tr key={row.lineNumber}>
                      <td className="py-1 pr-2 font-mono">{row.lineNumber}</td>
                      <td className="py-1 pr-2 font-mono">{row.categoryId}</td>
                      <td className="py-1 pr-2 font-semibold">{row.name}</td>
                      <td className="py-1 pr-2 font-mono">₹{row.price.toFixed(2)}</td>
                      <td className="py-1 pr-2 font-mono">
                        {row.cgstRate}%+{row.sgstRate}%
                      </td>
                      <td className="py-1 font-mono">{row.kitchenStation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {csvNotice && (
          <p
            role="status"
            data-testid="menu-csv-notice"
            className="text-xs font-semibold text-[var(--urqr-success)]"
          >
            {csvNotice}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.dish}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.price}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.kitchenStation}</th>
                <th className="px-3 py-2.5 text-right">{ADMIN_COPY.operations.availability}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {menuItems.map((item) => (
                <tr key={item.id} data-testid={`menu-item-row-${item.id}`}>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold">{item.name}</p>
                    <p className="text-[11px] text-[var(--urqr-text-muted)]">
                      {item.categoryName ?? item.categoryId}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    ₹{item.price.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      aria-label={`Station for ${item.name}`}
                      data-testid={`menu-station-${item.id}`}
                      value={item.kitchenStation ?? "ALL"}
                      onChange={(e) =>
                        updateStationMutation.mutate({
                          item,
                          station: e.target.value as KitchenStation,
                        })
                      }
                      className="h-8 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2 text-xs font-mono"
                    >
                      {STATIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      data-testid={`toggle-86-${item.id}`}
                      onClick={() =>
                        toggle86Mutation.mutate({
                          id: item.id,
                          available: !item.available,
                        })
                      }
                      className={`h-8 px-3 rounded-full text-xs font-bold cursor-pointer ${
                        item.available
                          ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                          : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                      }`}
                    >
                      {item.available ? "In Stock" : "86'd (Unavailable)"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dining Tables, QR Rotation & Batch QR PDF/SVG Sheet */}
      <section className="no-print rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold">
            Dining Tables, QR Rotation &amp; Batch Sticker Sheet
          </h2>
          <button
            type="button"
            data-testid="open-batch-qr-sheet-btn"
            onClick={openBatchStickerSheet}
            className="h-9 px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span>{ADMIN_COPY.operations.batchQr}</span>
          </button>
        </div>

        <form
          onSubmit={handleCreateTableSubmit}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <input
            type="text"
            data-testid="ops-table-code-input"
            value={tableCode}
            onChange={(e) => setTableCode(e.target.value.toUpperCase())}
            placeholder={ADMIN_COPY.operations.tableCodePlaceholder}
            className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
          />
          <input
            type="text"
            data-testid="ops-table-label-input"
            value={tableLabel}
            onChange={(e) => setTableLabel(e.target.value)}
            placeholder={ADMIN_COPY.operations.labelPlaceholder}
            className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
          />
          <button
            type="submit"
            data-testid="ops-create-table-btn"
            className="h-10 rounded-lg border border-[var(--urqr-primary)] text-[var(--urqr-primary)] hover:bg-[var(--urqr-surface-alt)] text-xs font-bold cursor-pointer"
          >
            Add Table
          </button>
        </form>

        <div className="divide-y divide-[var(--urqr-border)] rounded-lg border border-[var(--urqr-border)]">
          {tables.map((table) => (
            <div
              key={table.id}
              data-testid={`ops-table-row-${table.tableCode}`}
              className="p-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-bold">
                  {table.tableCode} · {table.label}
                </p>
                <p className="text-xs font-mono text-[var(--urqr-text-muted)] break-all">
                  {table.qrUrl}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid={`rotate-qr-btn-${table.tableCode}`}
                  onClick={() => rotateQrMutation.mutate(table.id)}
                  className="h-8 px-2.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{ADMIN_COPY.operations.rotateQr}</span>
                </button>
                <button
                  type="button"
                  data-testid={`toggle-table-status-${table.tableCode}`}
                  onClick={() =>
                    toggleTableMutation.mutate({
                      id: table.id,
                      active: !table.active,
                    })
                  }
                  className={`h-8 px-2.5 rounded-full text-xs font-bold cursor-pointer ${
                    table.active
                      ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                      : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                  }`}
                >
                  {table.active ? "Active" : "Disabled"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Device & urqr-bridge Health View */}
      <section className="no-print rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3">
        <h2 className="text-sm font-bold">{ADMIN_COPY.operations.deviceHealth}</h2>
        <div className="overflow-x-auto">
          <table
            data-testid="device-health-table"
            className="w-full text-left text-sm"
          >
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.terminal}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.terminalType}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.bridgeWebSocket}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.operations.lastSeen}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {devices.map((device) => {
                const stale = isDeviceStale(device.lastSeenAt, nowMs);
                return (
                  <tr
                    key={device.id}
                    data-testid={`device-row-${device.id}`}
                    className={stale ? "bg-[var(--urqr-error-bg)]/45" : ""}
                  >
                    <td className="px-3 py-2.5 font-semibold">{device.label}</td>
                    <td className="px-3 py-2.5 font-mono text-xs">
                      {device.deviceType}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          device.bridgeOnline && !stale
                            ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                            : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                        }`}
                      >
                        {device.bridgeOnline ? "ONLINE" : "OFFLINE"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[var(--urqr-text-muted)]">
                          {formatDeviceLastSeenAge(device.lastSeenAt, nowMs)}
                        </span>
                        {stale && (
                          <span
                            data-testid={`device-stale-badge-${device.id}`}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--urqr-error-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--urqr-error)]"
                          >
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            STALE (&gt; 2m)
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Batch Printable QR Sticker PDF/SVG Sheet Modal */}
      {batchStickers && (
        <div
          ref={batchModalRef}
          role="dialog"
          aria-modal="true"
          aria-label={ADMIN_COPY.operations.batchQr}
          data-testid="batch-qr-sheet-modal"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 shadow-xl">
            <div className="no-print flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-bold">
                  Batch QR Sticker Sheet ({batchStickers.length} tables)
                </h2>
                <p className="text-xs text-[var(--urqr-text-secondary)]">
                  Download vector SVG sheet or export print-ready PDF.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="download-qr-svg-btn"
                  onClick={handleDownloadSvgSheet}
                  className="h-9 px-3 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{ADMIN_COPY.operations.downloadSvg}</span>
                </button>
                <button
                  type="button"
                  data-testid="export-qr-pdf-btn"
                  onClick={handleExportPdfSheet}
                  className="h-9 px-3 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{ADMIN_COPY.operations.exportPdf}</span>
                </button>
                <button
                  type="button"
                  aria-label={ADMIN_COPY.operations.closeQrModal}
                  onClick={() => setBatchModalOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {batchExportNotice && (
              <p
                role="status"
                data-testid="batch-qr-export-notice"
                className="no-print mb-4 rounded-lg bg-[var(--urqr-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-success)]"
              >
                {batchExportNotice}
              </p>
            )}

            <div className="urqr-qr-print-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {batchStickers.map((sticker) => {
                const matrix = buildQrMatrix(sticker.fullUrl);
                const matrixSize = matrix.length || 21;
                return (
                  <div
                    key={sticker.tableCode}
                    data-testid={`batch-qr-card-${sticker.tableCode}`}
                    className="urqr-qr-print-card rounded-xl border border-[var(--urqr-border)] bg-white p-4 flex flex-col items-center text-center gap-2"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
                      {hotelName}
                    </p>
                    <p className="text-sm font-bold">
                      {sticker.label} ({sticker.tableCode})
                    </p>
                    <svg
                      width="126"
                      height="126"
                      viewBox={`0 0 ${matrixSize} ${matrixSize}`}
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label={`QR sticker for ${sticker.tableCode}`}
                    >
                      <rect width={matrixSize} height={matrixSize} fill="#FFFFFF" />
                      {matrix.map((row, r) =>
                        row.map((filled, c) =>
                          filled ? (
                            <rect
                              key={`${r}-${c}`}
                              x={c}
                              y={r}
                              width="1"
                              height="1"
                              fill="#3B2A1E"
                            />
                          ) : null,
                        ),
                      )}
                    </svg>
                    <p className="text-[10px] font-mono text-[var(--urqr-text-muted)] break-all">
                      {sticker.fullUrl}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
