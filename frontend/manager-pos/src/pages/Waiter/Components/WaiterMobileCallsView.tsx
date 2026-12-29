import { Banknote, BellRing, Check, CreditCard, Eye, Smartphone, Wallet } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import { formatWaiterFloorChairLabel } from "../Config/WaiterMobileConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterMobileApi";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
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
  attendingCallId?: string | null;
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
  attendingCallId,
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
          <BellRing size={18} className="text-[#D97706]" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
            Customer Calls
          </h2>
        </div>
        <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
          {customerCalls.length} active
        </span>
      </div>

      {isError ? (
        <div className="flex w-full min-w-0 items-start justify-between gap-2 rounded-2xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11px] font-semibold text-[#92400E]">
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
            Customer calls could not be loaded. {extractWaiterApiErrorMessage(error)}
          </span>
          <button
            type="button"
            onClick={onRetry}
            className="font-bold underline cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      ) : customerCalls.length === 0 ? (
        <div
          data-testid="waiter-mobile-calls-empty"
          className="flex-1 min-h-[calc(100dvh-220px)] rounded-[14px] border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-[28px] flex flex-col items-center justify-center text-center gap-3"
        >
          <div className="w-14 h-14 rounded-full bg-[#FEF6E7] border border-[#F3D9A4] flex items-center justify-center text-[#D97706] shadow-xs">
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
        <div className="space-y-3 min-w-0">
          {customerCalls.map((call) => {
            const matchedChair = liveTables.find(
              (t) => t.tableCode === call.tableCode,
            );
            const displayChairCode = formatWaiterFloorChairLabel(
              call.chairCode ?? call.tableCode,
            );
            const isBillSettlement = call.requestType === "BILL_SETTLEMENT";
            const callMeta = getCustomerBillCallMeta(call);
            const CallIcon = !isBillSettlement
              ? BellRing
              : callMeta.requestedMode === "UPI"
                ? Smartphone
                : callMeta.requestedMode === "CARD"
                  ? CreditCard
                  : callMeta.requestedMode === "CASH"
                    ? Banknote
                    : Wallet;

            return (
              <article
                key={call.id}
                data-testid={`waiter-mobile-call-card-${call.tableCode}`}
                className={`bg-[#FFFDF9] dark:bg-[#251D17] rounded-[14px] p-[16px] border-2 flex flex-col justify-between gap-3.5 shadow-xs min-w-0 overflow-hidden ${
                  callMeta.softBorderBgClass
                }`}
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className={`inline-flex items-center justify-center px-2.5 py-1 rounded-lg text-[#FFFDF9] text-xs font-extrabold tracking-wide shrink-0 ${
                          callMeta.accentBgClass
                        }`}
                      >
                        {displayChairCode}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-mono font-bold text-[#2B1F17] dark:text-[#F5EEE0] break-all whitespace-normal">
                        {matchedChair?.orderNumber
                          ? `#${matchedChair.orderNumber}`
                          : `ID-${call.id.slice(0, 8)}`}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide border shrink-0 whitespace-nowrap ${
                        callMeta.pillClass
                      }`}
                    >
                      {isBillSettlement && (
                        <CallIcon size={11} className="shrink-0" aria-hidden="true" />
                      )}
                      <span>{callMeta.badgeLabel}</span>
                    </span>
                  </div>

                  <div
                    className={`flex items-start gap-2.5 rounded-xl border p-3 min-w-0 overflow-hidden ${
                      callMeta.innerBoxClass
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-[#FFFDF9] ${
                        callMeta.accentBgClass
                      }`}
                    >
                      <CallIcon size={14} aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <p
                          className={`text-[10px] font-extrabold uppercase tracking-wider break-words [overflow-wrap:anywhere] min-w-0 ${
                            callMeta.titleTextClass
                          }`}
                        >
                          {callMeta.headline}
                        </p>
                        <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] shrink-0 whitespace-nowrap">
                          {call.timestamp}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-semibold text-[#2B1F17] dark:text-[#F5EEE0] leading-snug break-words [overflow-wrap:anywhere]">
                        {call.message}
                      </p>
                      {matchedChair?.orderNumber && (
                        <div
                          className={`pt-1.5 mt-1 flex items-center justify-between gap-2 border-t text-xs ${
                            isBillSettlement
                              ? "border-[#E6DEC8]/80 dark:border-[#43352A]"
                              : "border-[#F3D9A4]/80 dark:border-[#8A5634]/40"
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

                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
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
                      className={`flex-1 min-w-[min(125px,100%)] py-2.5 px-3 rounded-xl font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs ${callMeta.buttonClass}`}
                    >
                      <CallIcon size={14} aria-hidden="true" />
                      <span>{callMeta.ctaLabel}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectChair(call.tableCode)}
                      className="flex-1 min-w-[min(115px,100%)] py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye size={14} aria-hidden="true" />
                      <span>Open Chair</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid={`waiter-mobile-attend-call-${call.id}`}
                    disabled={Boolean(
                      isAttendingCall && (!attendingCallId || attendingCallId === call.id),
                    )}
                    onClick={() => {
                      onAttendCall(call.id);
                      if (isBillSettlement) {
                        if (onSettleBillCall) {
                          onSettleBillCall(call);
                        } else {
                          onSelectChair(call.tableCode);
                        }
                      }
                    }}
                    className={`flex-1 min-w-[min(115px,100%)] py-2.5 px-3 rounded-xl font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-wait disabled:opacity-60 ${
                      isBillSettlement
                        ? "bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8]"
                        : "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]"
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
