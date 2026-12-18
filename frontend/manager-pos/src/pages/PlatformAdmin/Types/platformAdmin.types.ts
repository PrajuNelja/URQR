export type PlatformHotelStatus = "ACTIVE" | "INACTIVE";
export type PlatformGroupStatus = "ACTIVE" | "SUSPENDED";
export type PlatformOutboxState = "PENDING" | "PROCESSING" | "DELIVERED" | "DEAD";
export type PlatformMessageCategory = "GENERAL" | "SUBSCRIPTION" | "FESTIVAL" | "OFFER";

export interface PlatformMessageSendRequest {
  subject: string;
  body: string;
  category: PlatformMessageCategory;
  sendToAll: boolean;
  hotelIds: string[];
  validUntil: string;
  renewBy?: string;
}

export interface PlatformMessageSendResponse {
  messageId: string;
  category: PlatformMessageCategory;
  audience: "ALL" | "SELECTED";
  recipientCount: number;
  createdAt: string;
  validUntil: string;
  renewBy: string | null;
}

export interface PlatformAdminHotelMessage {
  messageId: string;
  subject: string;
  body: string;
  category: PlatformMessageCategory;
  createdAt: string;
  validUntil: string;
  renewBy: string | null;
  readAt: string | null;
}

export interface PlatformHotelRenewalConfirmation {
  hotelId: string;
  status: PlatformHotelStatus;
  clearedSubscriptionNotices: number;
  confirmedAt: string;
}

export interface PlatformAuthResponse {
  accessToken: string;
  tokenType: string;
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  username: string;
  role: "PLATFORM_ADMIN" | string;
}

export interface PlatformHotelSummary {
  hotelId: string;
  name: string;
  currencyCode: string;
  timezone: string;
  status: PlatformHotelStatus;
  createdAt: string;
  activeChairCount: number;
  todayOrderCount: number;
}

export interface PlatformHotelPage {
  content: PlatformHotelSummary[];
  totalPages: number;
  totalElements: number;
  number: number;
  size: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}

export interface PlatformHotelResponse {
  id: string;
  name: string;
  currencyCode: string;
  timezone: string;
  dayCutoff: string;
  receiptDetails: Record<string, unknown>;
  status: PlatformHotelStatus;
  createdAt: string;
  upiId: string | null;
  branding: {
    matched: boolean;
    hotelId: string;
    brand: string;
    headline: string;
    description: string;
    highlights: string[];
  } | null;
}

export interface CreateHotelRequest {
  name: string;
  code: string;
  timezone: string;
  currency: string;
  managerUsername: string;
  managerPassword: string;
}

export interface CreateHotelResponse {
  hotelId: string;
  managerUserId: string;
  roleIds: Record<string, string>;
}

export interface CreateHotelStaffRequest {
  username: string;
  password: string;
  role: "MANAGER" | "CASHIER";
}

export interface PlatformHotelStaffResponse {
  id: string;
  hotelId: string;
  username: string;
  role: "MANAGER" | "CASHIER";
  status: string;
  createdAt: string;
}

export interface PlatformHotelGroup {
  id: string;
  name: string;
  status: PlatformGroupStatus;
  hotelCount: number;
}

export interface PlatformGroupHotel {
  hotelId: string;
  name: string;
  status: PlatformHotelStatus;
  currencyCode: string;
  timezone: string;
}

export interface PlatformGroupLinkResponse {
  groupId: string;
  hotelId: string;
  status: "LINKED";
}

export interface PlatformOverview {
  orderCount: number;
  grossSales: number;
  activeChairs: number;
  onlineBridges: number;
  totalChairs: number;
}

export interface PlatformHotelAnalytics {
  hotelId: string;
  hotelName: string;
  currencyCode: string;
  orderCount: number;
  grossSales: number;
  activeChairs: number;
  totalChairs: number;
}

export interface PlatformTelemetry {
  pendingOutbox: number;
  failedOutbox: number;
  deadLetterOutbox: number;
  hotelsOnline: number;
  bridgesOnline: number;
  bridgesOffline: number;
  hotelDevices: Array<{
    hotelId: string;
    onlineDevices: number;
    offlineDevices: number;
  }>;
}

export interface PlatformOutboxRetryResponse {
  eventId: string;
  hotelId: string;
  state: PlatformOutboxState;
  attempts: number;
  nextAttemptAt: string | null;
}

export interface PlatformAuditRecord {
  id: string;
  hotelId: string | null;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
}

export interface PlatformAuditPage {
  content: PlatformAuditRecord[];
  totalPages: number;
  totalElements: number;
  number: number;
  size: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}

export interface PlatformFeedbackSummary {
  totalFeedback: number;
  averageRating: number;
  ratingCounts: Record<string, number>;
  tagCounts: Record<string, number>;
  hotelId: string | null;
  allHotels: boolean;
}

export interface PlatformDevice {
  id: string;
  hotelId: string;
  deviceType: string;
  label: string;
  bridgeOnline: boolean;
  appVersion: string | null;
  lastSeenAt: string | null;
}

export interface PageQuery {
  page?: number;
  size?: number;
}

export interface HotelQuery extends PageQuery {
  search?: string;
  status?: PlatformHotelStatus | "";
}

export interface AuditQuery extends PageQuery {
  hotelId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
}
