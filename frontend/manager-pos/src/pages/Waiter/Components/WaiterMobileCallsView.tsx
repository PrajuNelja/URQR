import { BellRing, Check, Eye } from "lucide-react";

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

            return (
              <article
                key={call.id}
                data-testid={`waiter-mobile-call-card-${call.tableCode}`}
                className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-[12px] p-[16px] border-2 border-[#C53939]/65 flex flex-col justify-between gap-3.5 shadow-xs"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#C53939] text-[#FFFDF9] text-xs font-extrabold shrink-0">
                        {displayChairCode}
                      </span>
                      <span className="text-xs font-mono text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap truncate">
                        • {call.timestamp}
                      </span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FDF1F0] text-[#C53939] border border-[#F2C9C6] shrink-0">
                      CALLING
                    </span>
                  </div>

                  <p className="text-sm font-bold text-[#C53939] leading-snug">
                    {call.message}
                  </p>

                  {matchedChair?.orderNumber && (
                    <p className="flex items-center justify-between gap-2 text-xs font-mono text-[#78695B] dark:text-[#BFAEA0] min-w-0">
                      <span className="whitespace-nowrap truncate">
                        #{matchedChair.orderNumber}
                      </span>
                      <span className="shrink-0 font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                        ({formatInr(matchedChair.grandTotal)})
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectChair(call.tableCode)}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye size={14} aria-hidden="true" />
                    <span>Open Chair</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`waiter-mobile-attend-call-${call.id}`}
                    disabled={isAttendingCall}
                    onClick={() => onAttendCall(call.id)}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[#C53939] hover:bg-[#A62B2B] text-[#FFFDF9] font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-wait disabled:opacity-60"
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
