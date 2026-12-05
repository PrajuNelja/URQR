import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import axios from "axios";

import { Button } from "../../../../components/Buttons/Button";
import { IconButton } from "../../../../components/Buttons/IconButton";
import { PosIcon } from "../../../../components/Icons/PosIcon";
import { Alert } from "../../../../components/Notification/Alert";

import { useAuthStore } from "../../../../lib/authStore";
import { DASHBOARD_QUERY_KEY } from "../../../../queryClient";
import { useNetworkStatus } from "../../Hooks/useNetworkStatus";

import {
  formatInr,
  type OrderView,
} from "../../Types/Orders";

import { cancelOrder } from "../Billing/orderApi";

// ==========================================
// COMPONENT PROPS
// ==========================================

export interface CancelOrderModalProps {
  isOpen: boolean;
  order: OrderView | null;
  onClose: () => void;
}

// ==========================================
// CONSTANTS
// ==========================================

const MAX_REASON_LENGTH = 500;

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(:disabled)';

// ==========================================
// FOCUSABLE ELEMENTS
// ==========================================

function getFocusableElements(
  container: HTMLElement,
): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      FOCUSABLE_SELECTOR,
    ),
  ).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      !element.closest(
        '[aria-hidden="true"], [hidden], [inert]',
      ),
  );
}

// ==========================================
// CANCELLATION ERROR HANDLING
// ==========================================

function getCancellationError(
  error: unknown,
): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;

    const backendMessage =
      error.response?.data?.message;

    switch (status) {
      case 400:
        return typeof backendMessage === "string" &&
          backendMessage.trim()
          ? backendMessage
          : "Enter a valid cancellation reason and refund confirmation.";

      case 401:
        return "Your session has expired. Please sign in again.";

      case 403:
        return "Only authorized managers can cancel orders.";

      case 404:
        return "This order could not be found. Refresh the Dashboard.";

      case 409:
        return "This order cannot be cancelled in its current state. Refresh the order details.";

      default:
        if (!error.response) {
          return "Connection interrupted. Verify the order status before attempting cancellation again.";
        }

        return "Cancellation could not be confirmed. Verify the order status before retrying.";
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Unable to confirm cancellation. Verify the order status.";
}

// ==========================================
// MODAL BODY PROPS
// ==========================================

interface CancelOrderModalBodyProps {
  order: OrderView;
  onClose: () => void;
}

// ==========================================
// MODAL BODY
// ==========================================

function CancelOrderModalBody({
  order,
  onClose,
}: CancelOrderModalBodyProps) {
  const queryClient = useQueryClient();

  const isOnline = useNetworkStatus();

  const tenantId = useAuthStore(
    (state) => state.tenantId,
  );

  const accessToken = useAuthStore(
    (state) => state.accessToken,
  );

  const user = useAuthStore(
    (state) => state.user,
  );

  const normalizedRole =
    user?.role?.trim().toUpperCase();

  const isManager =
    normalizedRole === "MANAGER" ||
    normalizedRole === "ROLE_MANAGER";

  const [reason, setReason] = useState("");

  const [refundConfirmed, setRefundConfirmed] =
    useState(false);

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [requiresRefresh, setRequiresRefresh] =
    useState(false);

  const panelRef = useRef<HTMLDivElement>(null);

  const cancelBtnRef =
    useRef<HTMLButtonElement>(null);

  const busyRef = useRef(false);

  const onCloseRef = useRef(onClose);

  const titleId = useId();
  const descriptionId = useId();
  const reasonId = useId();
  const refundId = useId();

  // ========================================
  // PAYMENT AND CANCELLATION POLICY
  // ========================================

  const requiresRefund =
    order.paymentStatus === "PAID" ||
    order.paymentStatus === "PARTIAL";

  const isCancellable =
    (
      order.status === "OPEN" &&
      (
        order.paymentStatus === "UNPAID" ||
        order.paymentStatus === "PARTIAL"
      )
    ) ||
    (
      order.status === "COMPLETED" &&
      order.paymentStatus === "PAID"
    );

  const trimmedReason = reason.trim();

  const isReasonValid =
    trimmedReason.length > 0 &&
    reason.length <= MAX_REASON_LENGTH;

  const canConfirm =
    isManager &&
    Boolean(accessToken) &&
    Boolean(tenantId) &&
    isOnline &&
    isCancellable &&
    isReasonValid &&
    (!requiresRefund || refundConfirmed) &&
    !isSubmitting &&
    !requiresRefresh;

  // ========================================
  // KEEP CALLBACK UPDATED
  // ========================================

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // ========================================
  // KEYBOARD ACCESSIBILITY
  // ========================================

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    cancelBtnRef.current?.focus();

    const handleKeyDown = (
      event: KeyboardEvent,
    ) => {
      const panel = panelRef.current;

      if (!panel) return;

      // Escape closes only when not submitting.
      // Prevent the underlying Dashboard drawer
      // from processing the same Escape event.

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();

        if (!busyRef.current) {
          onCloseRef.current();
        }

        return;
      }

      if (event.key !== "Tab") return;

      const focusables =
        getFocusableElements(panel);

      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const first = focusables[0];

      const last =
        focusables[focusables.length - 1];

      const active =
        document.activeElement;

      if (!active || !panel.contains(active)) {
        event.preventDefault();

        (
          event.shiftKey ? last : first
        ).focus();

        return;
      }

      if (
        event.shiftKey &&
        (active === first || active === panel)
      ) {
        event.preventDefault();
        last.focus();
        return;
      }

      if (
        !event.shiftKey &&
        (active === last || active === panel)
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener(
      "keydown",
      handleKeyDown,
      true,
    );

    return () => {
      window.removeEventListener(
        "keydown",
        handleKeyDown,
        true,
      );

      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  // ========================================
  // CLOSE MODAL
  // ========================================

  const handleClose = () => {
    if (busyRef.current) return;

    onCloseRef.current();
  };

  // ========================================
  // CONFIRM ORDER CANCELLATION
  // ========================================

  const handleConfirm = async () => {
    if (busyRef.current || !canConfirm) {
      return;
    }

    const currentAuth =
      useAuthStore.getState();

    const currentRole =
      currentAuth.user?.role
        ?.trim()
        .toUpperCase();

    if (
      !currentAuth.accessToken ||
      currentAuth.tenantId !== tenantId ||
      currentAuth.user?.id !== user?.id ||
      (
        currentRole !== "MANAGER" &&
        currentRole !== "ROLE_MANAGER"
      )
    ) {
      setError(
        "Your session has changed. Reopen the order before continuing.",
      );

      setRequiresRefresh(true);
      return;
    }

    if (!navigator.onLine) {
      setError(
        "Order cancellation requires an online connection.",
      );
      return;
    }

    busyRef.current = true;

    setIsSubmitting(true);
    setError(null);

    try {
      // Reuse the existing Day 10 API.

      await cancelOrder(
        order.id,
        trimmedReason,
        requiresRefund
          ? refundConfirmed
          : false,
      );

      // Refresh Dashboard list, detail,
      // analytics and related cached queries.

      await queryClient.invalidateQueries({
        queryKey: DASHBOARD_QUERY_KEY,
      });

      busyRef.current = false;

      onCloseRef.current();
    } catch (requestError: unknown) {
      setError(
        getCancellationError(requestError),
      );

      // Do not blindly retry a cancellation
      // when the backend result is uncertain.

      const status = axios.isAxiosError(
        requestError,
      )
        ? requestError.response?.status
        : undefined;

      const shouldRefresh =
        status !== 400;

      if (shouldRefresh) {
        setRequiresRefresh(true);

        void queryClient.invalidateQueries({
          queryKey: DASHBOARD_QUERY_KEY,
        });
      }
    } finally {
      busyRef.current = false;
      setIsSubmitting(false);
    }
  };

  // ========================================
  // MODAL UI
  // ========================================

  return createPortal(
    <div
      id="cancel-order-modal"
      role="presentation"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#3B2A1E]/40 p-[16px]"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={isSubmitting}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-surface text-text shadow-xl focus:outline-none"
      >
        {/* =================================
            MODAL HEADER
        ================================= */}

        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-[16px]">
          <div className="flex items-center gap-2">
            <AlertTriangle
              size={20}
              className="shrink-0 text-error"
              aria-hidden="true"
            />

            <h2
              id={titleId}
              className="m-0 font-title-md text-[18px] leading-[24px] font-semibold text-text"
            >
              Cancel Order
            </h2>
          </div>

          <IconButton
            id="close-cancel-order-btn"
            variant="ghost"
            size="sm"
            label="Close cancellation modal"
            disabled={isSubmitting}
            onClick={handleClose}
            icon={
              <PosIcon
                name="close"
                size={18}
                aria-hidden="true"
              />
            }
            className="!h-[32px] !w-[32px] shrink-0 rounded-lg !text-text-secondary hover:!bg-surface-alt hover:!text-text"
          />
        </div>

        {/* =================================
            MODAL CONTENT
        ================================= */}

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void handleConfirm();
          }}
        >
          <div className="space-y-4 px-6 py-5">
            <p
              id={descriptionId}
              className="m-0 text-sm leading-5 text-text-secondary"
            >
              Are you sure you want to cancel
              this order? This action cannot
              be undone.
            </p>

            {/* ORDER DETAILS */}

            <div className="space-y-3 rounded-xl border border-border bg-surface-alt p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-text-secondary">
                  Order Number
                </span>

                <span className="font-mono text-sm font-semibold text-text">
                  {order.orderNumber}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-text-secondary">
                  Order Total
                </span>

                <span className="font-mono text-sm font-semibold text-text">
                  {formatInr(order.grandTotal)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-text-secondary">
                  Payment Status
                </span>

                <span className="text-sm font-semibold text-text">
                  {order.paymentStatus}
                </span>
              </div>
            </div>

            {/* CANCELLATION REASON */}

            <div className="flex flex-col gap-2">
              <label
                htmlFor={reasonId}
                className="text-xs font-semibold uppercase tracking-wide text-text"
              >
                Cancellation Reason
                <span className="ml-1 text-error">
                  *
                </span>
              </label>

              <textarea
                id={reasonId}
                name="reason"
                value={reason}
                required
                maxLength={MAX_REASON_LENGTH}
                rows={4}
                disabled={isSubmitting}
                placeholder="Enter the reason for cancellation..."
                onChange={(event) => {
                  setReason(event.target.value);

                  if (!requiresRefresh) {
                    setError(null);
                  }
                }}
                className="w-full resize-none rounded-[10px] border border-border bg-surface px-3 py-3 text-sm text-text outline-none transition-all placeholder:text-text-secondary focus:outline focus:outline-2 focus:outline-primary focus:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              />

              <div className="flex justify-end">
                <span className="text-xs text-text-secondary">
                  {reason.length}/
                  {MAX_REASON_LENGTH}
                </span>
              </div>
            </div>

            {/* REFUND CONFIRMATION */}

            {requiresRefund && (
              <div className="rounded-xl border border-border bg-surface-alt p-3">
                <p className="mb-2 mt-0 text-sm font-semibold text-text">
                  Manual refund required
                </p>

                <p className="mb-3 mt-0 text-xs leading-5 text-text-secondary">
                  Complete the actual refund
                  before cancelling this order.
                  This action records the refund;
                  it does not automatically
                  transfer money to the customer.
                </p>

                <label
                  htmlFor={refundId}
                  className="flex cursor-pointer items-start gap-3"
                >
                  <input
                    id={refundId}
                    type="checkbox"
                    checked={refundConfirmed}
                    disabled={isSubmitting}
                    onChange={(event) =>
                      setRefundConfirmed(
                        event.target.checked,
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                  />

                  <span className="text-sm font-medium text-text">
                    I confirm that the actual
                    refund has been completed.
                  </span>
                </label>
              </div>
            )}

            {/* OFFLINE WARNING */}

            {!isOnline && (
              <Alert
                type="error"
                title="Offline"
                className="p-3"
              >
                Order cancellation requires
                an online connection.
              </Alert>
            )}

            {/* AUTHORIZATION WARNING */}

            {(!isManager ||
              !accessToken ||
              !tenantId) && (
              <Alert
                type="error"
                title="Authorization required"
                className="p-3"
              >
                An authenticated manager
                session is required.
              </Alert>
            )}

            {/* ORDER STATE WARNING */}

            {!isCancellable && (
              <Alert
                type="error"
                title="Cannot cancel order"
                className="p-3"
              >
                This order cannot be cancelled
                in its current state.
              </Alert>
            )}

            {/* API ERROR */}

            {error && (
              <Alert
                type="error"
                title="Cancellation unsuccessful"
                className="p-3"
              >
                {error}
              </Alert>
            )}

            {requiresRefresh && (
              <p className="m-0 text-xs leading-5 text-text-secondary">
                Close this modal and verify the
                latest order details before
                attempting another cancellation.
              </p>
            )}
          </div>

          {/* =================================
              MODAL FOOTER
          ================================= */}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border bg-surface-alt/50 px-6 py-4">
            <Button
              ref={cancelBtnRef}
              id="dismiss-cancel-order-btn"
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={handleClose}
              className="font-label-lg rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-text shadow-none hover:bg-surface-alt"
            >
              Go Back
            </Button>

            <Button
              id="confirm-cancel-order-btn"
              type="submit"
              variant="danger"
              disabled={!canConfirm}
              isLoading={isSubmitting}
              className="font-label-lg rounded-xl bg-error px-[18px] py-2 text-sm font-semibold text-on-primary shadow-none hover:bg-[#7F1D1D]"
            >
              {isSubmitting
                ? "Cancelling..."
                : "Confirm Cancellation"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

// ==========================================
// EXPORTED COMPONENT
// ==========================================

export function CancelOrderModal({
  isOpen,
  order,
  onClose,
}: CancelOrderModalProps) {
  if (!isOpen || !order) {
    return null;
  }

  return (
    <CancelOrderModalBody
      key={order.id}
      order={order}
      onClose={onClose}
    />
  );
}

export default CancelOrderModal;