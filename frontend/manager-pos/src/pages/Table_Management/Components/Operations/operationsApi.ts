import { apiClient } from "../../../../lib/apiClient";

export interface IngredientView {
  id: string;
  name: string;
  baseUnit: string;
  active: boolean;
  availableQuantity: number;
  reservedQuantity: number;
}

export interface RecipeLine {
  ingredientId: string;
  quantityPerUnit: number;
  unit?: string;
}

export interface CourseView {
  courseNumber: number;
  label: string;
  state: "HELD" | "FIRED" | "COMPLETED" | string;
  firedAt: string | null;
  firedBy: string | null;
  completedAt: string | null;
  version: number;
  itemCount: number;
}

export interface ShiftView {
  id: string;
  operatorId: string;
  drawerCode: string;
  state: "OPEN" | "CLOSED" | string;
  openingFloat: number;
  closingCount: number | null;
  expectedCash: number | null;
  variance: number | null;
  businessDate: string;
  openedAt: string;
  closedAt: string | null;
}

export interface RefundView {
  id: string;
  paymentId: string;
  amount: number;
  status: string;
  reason: string;
  providerRefundId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CashRefundView {
  id: string;
  paymentId: string;
  amount: number;
  status: string;
}

export interface CashRefundPaymentView {
  id: string;
  amount: number;
  refundedAmount: number;
}

export interface RefundablePaymentView {
  id: string;
  method: "CASH" | "UPI" | "CARD" | string;
  amount: number;
  refundedAmount: number;
  referenceNo: string | null;
  createdAt: string;
}

export async function listIngredients(): Promise<IngredientView[]> {
  return (await apiClient.get<IngredientView[]>("/inventory/ingredients")).data;
}

export async function createIngredient(input: {
  name: string;
  baseUnit: string;
  initialQuantity: number;
}): Promise<IngredientView> {
  return (await apiClient.post<IngredientView>("/inventory/ingredients", input)).data;
}

export async function adjustIngredientStock(
  ingredientId: string,
  input: { quantityDelta: number; reason: string },
  idempotencyKey: string,
): Promise<IngredientView> {
  return (
    await apiClient.post<IngredientView>(
      `/inventory/ingredients/${encodeURIComponent(ingredientId)}/adjustments`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    )
  ).data;
}

export async function getMenuRecipe(menuItemId: string): Promise<RecipeLine[]> {
  return (
    await apiClient.get<RecipeLine[]>(
      `/inventory/menu-items/${encodeURIComponent(menuItemId)}/recipe`,
    )
  ).data;
}

export async function replaceMenuRecipe(
  menuItemId: string,
  components: RecipeLine[],
): Promise<RecipeLine[]> {
  return (
    await apiClient.put<RecipeLine[]>(
      `/inventory/menu-items/${encodeURIComponent(menuItemId)}/recipe`,
      { components },
    )
  ).data;
}

export async function getAddonRecipe(addonId: string): Promise<RecipeLine[]> {
  return (
    await apiClient.get<RecipeLine[]>(
      `/inventory/menu-item-addons/${encodeURIComponent(addonId)}/recipe`,
    )
  ).data;
}

export async function replaceAddonRecipe(
  addonId: string,
  components: RecipeLine[],
): Promise<RecipeLine[]> {
  return (
    await apiClient.put<RecipeLine[]>(
      `/inventory/menu-item-addons/${encodeURIComponent(addonId)}/recipe`,
      { components },
    )
  ).data;
}

export async function listOrderCourses(orderId: string): Promise<CourseView[]> {
  return (
    await apiClient.get<CourseView[]>(
      `/orders/${encodeURIComponent(orderId)}/courses`,
    )
  ).data;
}

export async function fireOrderCourse(
  orderId: string,
  courseNumber: number,
): Promise<CourseView> {
  return (
    await apiClient.post<CourseView>(
      `/orders/${encodeURIComponent(orderId)}/courses/${courseNumber}/fire`,
    )
  ).data;
}

export async function getCurrentCashierShift(
  drawerCode?: string,
): Promise<ShiftView | null> {
  return (
    await apiClient.get<ShiftView | null>("/cashier-shifts/current", {
      params: drawerCode ? { drawerCode } : undefined,
    })
  ).data;
}

export async function listCashierShifts(state?: "OPEN" | "CLOSED"): Promise<ShiftView[]> {
  return (
    await apiClient.get<ShiftView[]>("/cashier-shifts", {
      params: state ? { state } : undefined,
    })
  ).data;
}

export async function openCashierShift(input: {
  drawerCode: string;
  openingFloat: number;
}): Promise<ShiftView> {
  return (await apiClient.post<ShiftView>("/cashier-shifts", input)).data;
}

export async function addCashMovement(
  shiftId: string,
  input: { type: "PAID_IN" | "PAID_OUT" | "ADJUSTMENT"; amount: number; reason: string },
  idempotencyKey: string,
): Promise<ShiftView> {
  return (
    await apiClient.post<ShiftView>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/movements`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    )
  ).data;
}

export async function listCashRefundPayments(
  shiftId: string,
  orderId: string,
): Promise<CashRefundPaymentView[]> {
  return (
    await apiClient.get<CashRefundPaymentView[]>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/orders/${encodeURIComponent(orderId)}/cash-refund-payments`,
    )
  ).data;
}

export async function recordCashRefund(
  shiftId: string,
  paymentId: string,
  input: { amount: number; reason: string },
  idempotencyKey: string,
): Promise<CashRefundView> {
  return (
    await apiClient.post<CashRefundView>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/refunds`,
      { ...input, paymentId },
      { headers: { "Idempotency-Key": idempotencyKey } },
    )
  ).data;
}

export async function closeCashierShift(
  shiftId: string,
  input: { countedCash: number; reason?: string },
): Promise<Record<string, unknown>> {
  return (
    await apiClient.post<Record<string, unknown>>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/close`,
      input,
    )
  ).data;
}

export async function getCashierZReport(
  shiftId: string,
): Promise<Record<string, unknown>> {
  return (
    await apiClient.get<Record<string, unknown>>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/z-report`,
    )
  ).data;
}

export async function getCashierZReportText(shiftId: string): Promise<string> {
  return (
    await apiClient.get<string>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/z-report/print`,
      { responseType: "text" },
    )
  ).data;
}

export async function getCashierZReportCsv(shiftId: string): Promise<Blob> {
  return (
    await apiClient.get<Blob>(
      `/cashier-shifts/${encodeURIComponent(shiftId)}/z-report.csv`,
      { responseType: "blob" },
    )
  ).data;
}

export async function listOrderPayments(orderId: string): Promise<RefundablePaymentView[]> {
  return (
    await apiClient.get<RefundablePaymentView[]>(
      `/orders/${encodeURIComponent(orderId)}/payments`,
    )
  ).data;
}

export async function requestOnlineRefund(
  paymentId: string,
  input: { amount: number; reason: string },
  idempotencyKey: string,
): Promise<RefundView> {
  return (
    await apiClient.post<RefundView>(
      `/payments/${encodeURIComponent(paymentId)}/refund`,
      input,
      { headers: { "Idempotency-Key": idempotencyKey } },
    )
  ).data;
}

export async function setManagerVoidPin(input: {
  pin: string;
  currentPin?: string;
}): Promise<{ success: boolean; message: string }> {
  return (await apiClient.post("/manager/void-pin", input)).data;
}

export async function requestManagerVoidApproval(input: {
  orderId: string;
  itemId: string;
  pin: string;
  reason: string;
}): Promise<{ success: boolean; approvalToken: string | null; message: string }> {
  return (
    await apiClient.post("/manager/void-pin/approvals", input)
  ).data;
}

export async function cancelOrderItem(
  orderId: string,
  itemId: string,
  reason: string,
  approvalToken?: string,
): Promise<unknown> {
  return (
    await apiClient.post(
      `/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/cancel`,
      { reason },
      approvalToken
        ? { headers: { "X-Manager-Void-Approval": approvalToken } }
        : undefined,
    )
  ).data;
}

export type ItemVoidRequest = { itemId: string; reason: string };

export async function requestItemVoid(orderId: string, itemId: string, reason: string) {
  return (await apiClient.post<ItemVoidRequest>(
    `/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/void-request`,
    { reason },
  )).data;
}

export async function listVoidRequests(orderId: string) {
  return (await apiClient.get<ItemVoidRequest[]>(
    `/orders/${encodeURIComponent(orderId)}/void-requests`,
  )).data;
}
