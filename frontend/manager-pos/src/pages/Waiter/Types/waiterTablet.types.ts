import type { KitchenOrderItem, KitchenStatus } from "@urqr/types";

import type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendOrderStatus,
  BackendPaymentStatus,
} from "../../Table_Management/Types/Orders";

export type WaiterTab = "tables" | "ready" | "calls";
export type WaiterMainView = "floor" | "menu";
export type VegFilterMode = "all" | "veg" | "nonveg";
export type PaymentSettlementMode = "UPI" | "CASH" | "CARD";

export type FloorFilterTab =
  | "ALL"
  | "FREE"
  | "COOKING"
  | "READY"
  | "BILL_DUE"
  | "VACATE_PENDING"
  | "CALLS";

export type FloorState =
  | "FREE"
  | "OCCUPIED"
  | "COOKING"
  | "READY"
  | "BILL_DUE"
  | "VACATE_PENDING";

export interface SyncTickerEvent {
  timestamp: string;
  channel: string;
  summary: string;
}

export interface FloorStateMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
  stripeClass: string;
  tabletopClass: string;
  cardAccentClass: string;
}

export interface TableChairConfig {
  chairs: number;
  occupiedChairs: number;
  occupiedChairIndexes?: number[];
}

export interface CustomerCallItem {
  id: string;
  tableCode: string;
  chairCode?: string | null;
  tableLabel: string;
  requestType?: "WAITER_CALL" | "BILL_SETTLEMENT";
  message: string;
  timestamp: string;
}

export interface CustomerCallResponse {
  id: string;
  tableCode: string;
  chairCode?: string | null;
  tableLabel: string;
  requestType: "WAITER_CALL" | "BILL_SETTLEMENT";
  message: string;
  status: "OPEN" | "ATTENDED";
  createdAt: string;
}

export interface LiveTableLineSummary {
  id?: string;
  menuItemId?: string | null;
  name: string;
  quantity: number;
  price?: number;
  lineTotal?: number;
}

export interface LiveTableStatusDto {
  tableId: string;
  tableCode: string;
  chairCode?: string | null;
  tableLabel: string;
  active: boolean;
  floorState: FloorState;
  orderId: string | null;
  orderNumber: string | null;
  orderStatus: BackendOrderStatus | null;
  orderSource: BackendOrderSource | null;
  kitchenStatus: BackendKitchenStatus | null;
  paymentStatus: BackendPaymentStatus | null;
  itemCount: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  billGroupId?: string | null;
  billGroupChairCodes?: string[];
  billGroupFloorState?: FloorState;
  billGroupGrandTotal?: number | null;
  billGroupBalanceDue?: number | null;
  billGroupItemCount?: number;
  billGroupWaiterNames?: string[];
  customerName: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  items: LiveTableLineSummary[];
}

export interface WaiterMenuItemAddon {
  id: string;
  name: string;
  priceDelta: number;
  available: boolean;
  sortOrder: number;
}

export interface WaiterMenuItem {
  id: string;
  categoryId: string;
  categoryName?: string | null;
  name: string;
  price: number;
  available: boolean;
  discountPercent?: number;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  kitchenStation?: string | null;
  imageUrl?: string | null;
  vegetarian?: boolean | null;
  dietaryType?: string | null;
  veg?: boolean | null;
  isVeg?: boolean | null;
  addons?: WaiterMenuItemAddon[];
}

export interface WaiterOrderLineInput {
  menuItemId: string;
  quantity: number;
  addonIds?: string[];
  notes?: string;
  courseNumber?: number;
}

export interface CreateWaiterOrderPayload {
  items: WaiterOrderLineInput[];
  chairCode?: string;
  tableCode?: string;
  orderType?: "DINE_IN" | "TAKEAWAY";
  payments?: Array<{
    method: "CASH" | "UPI" | "CARD";
    amount: number;
    reference?: string;
  }>;
}

export interface WaiterKitchenTicket {
  id: string;
  orderId?: string;
  roundNumber?: number;
  orderNumber: string;
  items: KitchenOrderItem[];
  notes?: string | null;
  kitchenStatus: KitchenStatus;
  createdAt: string;
  kitchenUpdatedAt?: string | null;
  orderSource?: "POS" | "QR_CUSTOMER" | "WAITER" | null;
  tableCode?: string | null;
  chairCode?: string | null;
  tableLabel?: string | null;
  tableNumber?: string | null;
  customerName?: string | null;
}

export interface WaiterFloorPageProps {
  enableRealtime?: boolean;
  onLogout?: () => void;
}

export interface WaiterChairCancellationNotice {
  orderId: string;
  orderNumber: string;
  chairCode: string;
  reason?: string | null;
  cancelledAmount: number;
  cancelledAt: string;
}

export interface WaiterMenuViewProps {
  tables: LiveTableStatusDto[];
  initialTableCode: string | null;
  embedded?: boolean;
  onBackToFloor: () => void;
  onOrderSuccess: (message: string) => void;
  onOrderError: (message: string) => void;
}

export interface WaiterOrderSheetProps {
  table: LiveTableStatusDto | null;
  liveTables?: LiveTableStatusDto[];
  chairs?: number;
  occupiedChairs?: number;
  occupiedChairIndexes?: number[];
  activeCall?: CustomerCallItem | null;
  chairCancellations?: WaiterChairCancellationNotice[];
  hasUnvacatedCancel?: boolean;
  onDismissCancellation?: (orderId: string) => void;
  onClose: () => void;
  onOpenFullMenu?: (tableCode: string) => void;
  onAdjustChairs?: (tableCode: string, delta: number) => void;
  onToggleChairSeat?: (tableCode: string, chairIndex: number) => void;
  onSelectGroupChair?: (tableCode: string) => void;
  onVacateTable?: (tableCode: string) => void;
  onTransferComplete?: (targetChairCode: string) => void;
  onAttendCall?: (callId: string) => void;
  autoOpenPaymentMode?: PaymentSettlementMode | "OPEN" | null;
  onAutoOpenPaymentHandled?: () => void;
  onOrderSuccess?: (message: string) => void;
  onOrderError?: (message: string) => void;
}
