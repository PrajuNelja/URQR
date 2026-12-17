import { Banknote, BellRing, Check, Eye } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import { formatWaiterFloorChairLabel } from "../Config/WaiterMobileConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterMobileApi";
import type {
  CustomerCallItem,
  LiveTableStatusDto,
} from "../Types/waiterMobile.types";

export interface WaiterMobileCallsViewProps {
  customerCalls: CustomerCallItem[];
  liveTables: LiveTableStatusDto[];
  isError: boolean;
  error: unknown;
  isAttendingCall: boolean;
  onRetry: () => void;
  onSelectChair: (chairCode: string) => void;
  onSettleBillCall?: (call: CustomerCallItem) => void;
  onAttendCall: (callId: string) => void;
}

export function WaiterMobileCallsView({
  customerCalls,
  liveTables,
  isError,
  error,
  isAttendingCall,
  onRetry,
  onSelectChair,
  onSettleBillCall,
  onAttendCall,
}: WaiterMobileCallsViewProps) {
  return (
    <section
      aria-label="Customer assistance calls"
      data-testid="waiter-mobile-calls-screen"
      className="flex-1 flex flex-col gap-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing size={18} className="text-[#C53939]" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
            Customer Calls
          </h2>
        </div>
        <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
          {customerCalls.length} active
        </span>
      </div>

      {isError ? (
        <div className="rounded-[12px] border border-[#F2C9C6] bg-[#FDF1F0] p-[16px] text-xs text-[#C53939]">
          Customer calls could not be loaded. {extractWaiterApiErrorMessage(error)}
          <button
            type="button"
            onClick={onRetry}
            className="ml-2 font-bold underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : customerCalls.length === 0 ? (
        <div
          data-testid="waiter-mobile-calls-empty"
          className="flex-1 min-h-[calc(100dvh-220px)] rounded-[14px] border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-[28px] flex flex-col items-center justify-center text-center gap-3"
        >
          <div className="w-14 h-14 rounded-full bg-[#FDF1F0] border border-[#F2C9C6] flex items-center justify-center text-[#C53939] shadow-xs">
            <BellRing size={24} aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-xs">
            <p className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
              No active calls
            </p>
            <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
              Guest assistance and bill requests will appear here.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {customerCalls.map((call) => {
            const matchedChair = liveTables.find(
              (t) => t.tableCode === call.tableCode,
            );
            const displayChairCode = formatWaiterFloorChairLabel(
              call.chairCode ?? call.tableCode,
            );
            const isBillSettlement = call.requestType === "BILL_SETTLEMENT";

            return (
              <article
                key={call.id}
                data-testid={`waiter-mobile-call-card-${call.tableCode}`}
                className={`bg-[#FFFDF9] dark:bg-[#251D17] rounded-[14px] p-[16px] border-2 flex flex-col justify-between gap-3.5 shadow-xs ${
                  isBillSettlement
                    ? "border-[#D97706]/80 bg-[#FEF6E7]/35"
                    : "border-[#C53939]/65"
                }`}
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className={`inline-flex items-center justify-center px-2.5 py-1 rounded-lg text-[#FFFDF9] text-xs font-extrabold tracking-wide shrink-0 ${
                          isBillSettlement ? "bg-[#D97706]" : "bg-[#C53939]"
                        }`}
                      >
                        {displayChairCode}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-mono font-bold text-[#2B1F17] dark:text-[#F5EEE0] whitespace-nowrap truncate">
                        {matchedChair?.orderNumber
                          ? `#${matchedChair.orderNumber}`
                          : `ID-${call.id.slice(0, 8)}`}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide border shrink-0 whitespace-nowrap ${
                        isBillSettlement
                          ? "bg-[#FEF6E7] text-[#B45309] border-[#F3D9A4]"
                          : "bg-[#FDF1F0] text-[#C53939] border-[#F2C9C6]"
                      }`}
                    >
                      {isBillSettlement && (
                        <Banknote size={11} className="shrink-0" aria-hidden="true" />
                      )}
                      <span>{isBillSettlement ? "SETTLE BILL" : "CALLING"}</span>
                    </span>
                  </div>

                  <div
                    className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                      isBillSettlement
                        ? "border-[#F3D9A4] bg-[#FEF6E7]/75 dark:bg-[#3A2B18]/45 dark:border-[#8A5634]/60"
                        : "border-[#F2C9C6] bg-[#FDF1F0]/75 dark:bg-[#3A1E1E]/40 dark:border-[#8E3535]/50"
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        isBillSettlement
                          ? "bg-[#D97706] text-[#FFFDF9]"
                          : "bg-[#C53939] text-[#FFFDF9]"
                      }`}
                    >
                      {isBillSettlement ? (
                        <Banknote size={14} aria-hidden="true" />
                      ) : (
                        <BellRing size={14} aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-[10px] font-extrabold uppercase tracking-wider truncate ${
                            isBillSettlement
                              ? "text-[#92400E] dark:text-[#F3D9A4]"
                              : "text-[#9B1C1C]"
                          }`}
                        >
                          {isBillSettlement
                            ? "Cash Settlement Requested"
                            : "Customer Assistance"}
                        </p>
                        <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] shrink-0 whitespace-nowrap">
                          {call.timestamp}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-semibold text-[#2B1F17] dark:text-[#F5EEE0] leading-snug break-words">
                        {call.message}
                      </p>
                      {matchedChair?.orderNumber && (
                        <div
                          className={`pt-1.5 mt-1 flex items-center justify-between gap-2 border-t text-xs ${
                            isBillSettlement
                              ? "border-[#F3D9A4]/80 dark:border-[#8A5634]/40"
                              : "border-[#F2C9C6]/80 dark:border-[#8E3535]/40"
                          }`}
                        >
                          <span className="font-semibold text-[#78695B] dark:text-[#BFAEA0]">
                            Bill Amount
                          </span>
                          <span className="font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                            {formatInr(matchedChair.grandTotal)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {isBillSettlement ? (
                    <button
                      type="button"
                      data-testid={`waiter-mobile-settle-bill-call-${call.id}`}
                      onClick={() => {
                        if (onSettleBillCall) {
                          onSettleBillCall(call);
                        } else {
                          onSelectChair(call.tableCode);
                        }
                      }}
                      className="flex-1 min-w-[125px] py-2.5 px-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9] font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Banknote size={14} aria-hidden="true" />
                      <span>Settle Bill</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectChair(call.tableCode)}
                      className="flex-1 min-w-[115px] py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye size={14} aria-hidden="true" />
                      <span>Open Chair</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid={`waiter-mobile-attend-call-${call.id}`}
                    disabled={isAttendingCall}
                    onClick={() => onAttendCall(call.id)}
                    className={`flex-1 min-w-[115px] py-2.5 px-3 rounded-xl font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-wait disabled:opacity-60 ${
                      isBillSettlement
                        ? "bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8]"
                        : "bg-[#C53939] hover:bg-[#A62B2B] text-[#FFFDF9]"
                    }`}
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>Attend Call</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
