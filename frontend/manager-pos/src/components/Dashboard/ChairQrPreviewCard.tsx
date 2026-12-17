import { useState } from "react";
import { Check, Copy, ExternalLink, Printer, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { Button } from "../Buttons/Button";
import { useHotelProfile } from "../../lib/useHotelProfile";

const DEFAULT_BRIDGE_WS_URL =
  import.meta.env.VITE_BRIDGE_WS_URL || "ws://localhost:9101/ws";

async function sendChairQrToBridge(payload: {
  scheme: string;
  host: string;
  hotelCode: string;
  tableCode: string;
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
        // Ignore close errors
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
          message?: string;
        };
        if (parsed.event === "printer_status") return;
        if (typeof parsed.success === "boolean") {
          done({
            success: parsed.success,
            message:
              parsed.message ||
              (parsed.success
                ? "Chair QR sticker sent to printer."
                : "Printer failed to print Chair QR sticker."),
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

export interface ChairQrPreviewCardProps {
  chairCode: string | null;
  absoluteQrUrl: string | null;
  hotelCode: string;
  onFeedback: (feedback: { kind: "success" | "error"; text: string }) => void;
}

export function ChairQrPreviewCard({
  chairCode,
  absoluteQrUrl,
  hotelCode,
  onFeedback,
}: ChairQrPreviewCardProps) {
  const { hotelName } = useHotelProfile();
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);

  const handleCopy = async () => {
    if (!absoluteQrUrl) return;
    try {
      await navigator.clipboard.writeText(absoluteQrUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onFeedback({ kind: "error", text: "Unable to copy QR link." });
    }
  };

  const handlePrint = async () => {
    if (!chairCode || !absoluteQrUrl) return;
    setPrinting(true);
    let scheme = "http";
    let host = "localhost:5174";
    try {
      const parsed = new URL(absoluteQrUrl);
      scheme = parsed.protocol.replace(":", "") || "http";
      host = parsed.host || host;
    } catch {
      // Fallback to default customer origin
    }
    const result = await sendChairQrToBridge({
      scheme,
      host,
      hotelCode,
      tableCode: chairCode,
      hotelName: hotelName || "",
      tableLabel: chairCode,
    });
    setPrinting(false);
    onFeedback({
      kind: result.success ? "success" : "error",
      text: result.message,
    });
  };

  return (
    <aside
      aria-label={
        chairCode
          ? `QR sticker preview for ${chairCode}`
          : "QR sticker preview"
      }
      className="flex-1 flex flex-col rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-4 space-y-3.5"
    >
      {chairCode && absoluteQrUrl ? (
        <>
          <div className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6] px-4 py-5 flex flex-col items-center text-center gap-2.5">
            {hotelName && (
              <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#8B5E3C]">
                {hotelName}
              </p>
            )}
            <p className="text-lg font-bold text-[#3B2A1E] leading-tight">
              Chair {chairCode}
            </p>

            <div className="rounded-xl bg-white p-3 border border-[#E4D8C3] shadow-[0_2px_8px_rgba(59,42,30,0.06)] mt-0.5">
              <QRCodeSVG
                value={absoluteQrUrl}
                size={176}
                level="M"
                fgColor="#3B2A1E"
                bgColor="#FFFFFF"
                role="img"
                aria-label={`QR code for ${chairCode}`}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[#E4D8C3] bg-[#FAF3E6] px-2.5 py-2">
            <span className="flex-1 min-w-0 truncate text-[11px] font-mono text-[#3B2A1E]">
              {absoluteQrUrl}
            </span>
            <a
              href={absoluteQrUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open QR URL for ${chairCode}`}
              className="text-[#5C3D26] hover:text-[#3B2A1E] shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleCopy()}
              leftIcon={
                copied ? (
                  <Check size={14} className="text-[#2F6B3B]" aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )
              }
              className="!h-[42px] !rounded-lg !bg-[#FFFDF8] !border-[#D5C5AA] hover:!bg-[#FAF3E6] !text-[#3B2A1E] !text-[13.5px] !font-semibold"
            >
              {copied ? "Copied" : "Copy Link"}
            </Button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid="print-qr-btn"
              isLoading={printing}
              onClick={() => void handlePrint()}
              leftIcon={<Printer size={14} aria-hidden="true" />}
              className="!h-[42px] !rounded-lg !bg-[#5C3D26] hover:!bg-[#4A301D] !text-[13.5px] !font-semibold"
            >
              Print QR
            </Button>
          </div>
        </>
      ) : (
        <div className="flex-1 rounded-xl border border-dashed border-[#D5C5AA] bg-[#FAF3E6]/50 p-6 flex flex-col items-center justify-center text-center gap-2.5 min-h-[280px]">
          <div className="w-12 h-12 rounded-full bg-white border border-[#E4D8C3] flex items-center justify-center text-[#8B5E3C]">
            <QrCode size={22} aria-hidden="true" />
          </div>
          <p className="text-xs font-bold text-[#3B2A1E]">
            {chairCode ? `No QR cached for ${chairCode}` : "No QR selected"}
          </p>
          <p className="text-[11px] text-[#7A6A5A]">
            Click <strong>Rotate QR</strong> on any chair
          </p>
        </div>
      )}
    </aside>
  );
}
