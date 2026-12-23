import type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendOrderStatus,
  BackendPaymentStatus,
} from "../../Table_Management/Types/Orders";
import type {
  CreateWaiterOrderPayload,
  CustomerCallItem,
  CustomerCallResponse,
  FloorFilterTab,
  FloorState,
  FloorStateMeta,
  LiveTableLineSummary,
  LiveTableStatusDto,
  PaymentSettlementMode,
  TableChairConfig,
  VegFilterMode,
  WaiterChairCancellationNotice,
  WaiterFloorPageProps,
  WaiterKitchenTicket,
  WaiterMenuItem,
  WaiterOrderLineInput,
  WaiterOrderSheetProps,
} from "./waiterTablet.types";

export type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendOrderStatus,
  BackendPaymentStatus,
  CreateWaiterOrderPayload,
  CustomerCallItem,
  CustomerCallResponse,
  FloorFilterTab,
  FloorState,
  FloorStateMeta,
  LiveTableLineSummary,
  LiveTableStatusDto,
  PaymentSettlementMode,
  TableChairConfig,
  VegFilterMode,
  WaiterChairCancellationNotice,
  WaiterFloorPageProps,
  WaiterKitchenTicket,
  WaiterMenuItem,
  WaiterOrderLineInput,
  WaiterOrderSheetProps,
};

export type WaiterMobileTab = "floor" | "ready" | "calls";

export type WaiterMobileScreen =
  | { view: "floor" }
  | { view: "ready" }
  | { view: "calls" }
  | { view: "items"; chairCode: string; returnTo: "floor" | "order" }
  | { view: "basket"; chairCode: string; returnTo: "floor" | "order" }
  | { view: "order"; chairCode: string }
  | { view: "payment"; chairCode: string };

export interface WaiterMobileFloorPageProps {
  enableRealtime?: boolean;
  onLogout?: () => void;
}
