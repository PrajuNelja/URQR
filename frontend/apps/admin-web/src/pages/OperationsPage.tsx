import { useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Printer, QrCode, RefreshCw, Upload, X } from "lucide-react";
import { KitchenStationSchema, type KitchenStation } from "@urqr/types";
import {
  createMenuItem,
  createTable,
  fetchQrBatchStickers,
  formatAdminApiError,
  listAllMenuItems,
  listDevices,
  listMenuCategories,
  listTables,
  rotateTableQr,
  toggleMenuItemAvailability,
  toggleTableStatus,
  updateMenuItem,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import {
  buildBatchQrSvgSheet,
  buildQrMatrix,
  triggerFileDownload,
  type QrBatchSticker,
} from "../lib/qrSvg";
import { useAdminAuthStore } from "../stores/adminAuthStore";

const STATIONS = KitchenStationSchema.options;

export function OperationsPage() {
  const queryClient = useQueryClient();
  const hotelId = useAdminAuthStore((s) => s.hotelId) || "HTLGRA0001";
  const hotelName =
    useAdminAuthStore((s) => s.activeHotelName) || "Grand Horizon Hotel";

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
  const [batchStickers, setBatchStickers] = useState<QrBatchSticker[] | null>(
    null,
  );
  const [batchExportNotice, setBatchExportNotice] = useState<string | null>(null);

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
    mutationFn: async (rawCsv: string) => {
      const lines = rawCsv
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.toLowerCase().startsWith("categoryid,"));

      let imported = 0;
      const defaultCategoryId = categoriesQuery.data?.[0]?.id || "CAT-1";
      for (const line of lines) {
        const [catCol, nameCol, priceCol, cgstCol, sgstCol, stationCol] = line
          .split(",")
          .map((part) => part.trim());
        const price = Number(priceCol);
        if (!nameCol || !Number.isFinite(price) || price <= 0) {
          continue;
        }
        const parsedStation = KitchenStationSchema.safeParse(
          (stationCol || "ALL").toUpperCase(),
        );
        await createMenuItem({
          categoryId: catCol || defaultCategoryId,
          name: nameCol,
          price,
          cgstRate: Number.isFinite(Number(cgstCol)) ? Number(cgstCol) : 2.5,
          sgstRate: Number.isFinite(Number(sgstCol)) ? Number(sgstCol) : 2.5,
          vatRate: 0,
          kitchenStation: parsedStation.success ? parsedStation.data : "ALL",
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
    },
  });

  const rotateQrMutation = useMutation({
    mutationFn: rotateTableQr,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.tables(hotelId),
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
    },
  });

  const batchMutation = useMutation({
    mutationFn: () => fetchQrBatchStickers(),
    onSuccess: (stickers) => {
      setBatchStickers(stickers);
      setBatchExportNotice(null);
    },
  });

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
          <h2 className="text-sm font-bold">Menu 86 Toggles &amp; Bulk CSV Import</h2>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--urqr-primary)] cursor-pointer">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Load CSV File</span>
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
            rows={2}
            data-testid="menu-csv-textarea"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="categoryId,name,price,cgstRate,sgstRate,kitchenStation"
            className="flex-1 rounded-lg border border-[var(--urqr-border-strong)] bg-white p-2.5 text-xs font-mono"
          />
          <button
            type="button"
            data-testid="import-menu-csv-btn"
            disabled={bulkCsvMutation.isPending}
            onClick={() => bulkCsvMutation.mutate(csvText)}
            className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            {bulkCsvMutation.isPending ? "Importing..." : "Import Menu CSV"}
          </button>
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
                <th className="px-3 py-2.5">Dish</th>
                <th className="px-3 py-2.5">Price</th>
                <th className="px-3 py-2.5">Kitchen Station</th>
                <th className="px-3 py-2.5 text-right">86 / Availability</th>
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
            onClick={() => batchMutation.mutate()}
            className="h-9 px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span>Batch QR Sticker Sheet (PDF / SVG)</span>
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
            placeholder="Table Code (e.g. T08)"
            className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
          />
          <input
            type="text"
            data-testid="ops-table-label-input"
            value={tableLabel}
            onChange={(e) => setTableLabel(e.target.value)}
            placeholder="Label (e.g. Rooftop 8)"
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
                  <span>Rotate QR</span>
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
        <h2 className="text-sm font-bold">Device &amp; urqr-bridge Health Telemetry</h2>
        <div className="overflow-x-auto">
          <table
            data-testid="device-health-table"
            className="w-full text-left text-sm"
          >
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-3 py-2.5">Terminal</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Bridge WebSocket</th>
                <th className="px-3 py-2.5">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {devices.map((device) => (
                <tr key={device.id} data-testid={`device-row-${device.id}`}>
                  <td className="px-3 py-2.5 font-semibold">{device.label}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {device.deviceType}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        device.bridgeOnline
                          ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                          : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                      }`}
                    >
                      {device.bridgeOnline ? "ONLINE" : "OFFLINE"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-[var(--urqr-text-muted)]">
                    {device.lastSeenAt || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Batch Printable QR Sticker PDF/SVG Sheet Modal */}
      {batchStickers && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Batch QR Sticker Sheet"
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
                  <span>Download SVG Sheet</span>
                </button>
                <button
                  type="button"
                  data-testid="export-qr-pdf-btn"
                  onClick={handleExportPdfSheet}
                  className="h-9 px-3 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export PDF Sheet</span>
                </button>
                <button
                  type="button"
                  aria-label="Close batch QR modal"
                  onClick={() => setBatchStickers(null)}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {batchStickers.map((sticker) => {
                const matrix = buildQrMatrix(sticker.fullUrl);
                return (
                  <div
                    key={sticker.tableCode}
                    data-testid={`batch-qr-card-${sticker.tableCode}`}
                    className="rounded-xl border border-[var(--urqr-border)] bg-white p-4 flex flex-col items-center text-center gap-2"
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
                      viewBox="0 0 21 21"
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label={`QR sticker for ${sticker.tableCode}`}
                    >
                      <rect width="21" height="21" fill="#FFFFFF" />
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
