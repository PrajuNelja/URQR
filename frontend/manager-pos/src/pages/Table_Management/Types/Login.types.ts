import type { NotificationType } from "../../../components/Notification/Notification.types";

export interface LoginFeedback {
  isOpen: boolean;
  type: NotificationType;
  message: string;
}

export interface HotelBranding {
  matched?: boolean;
  hotelId?: string | null;
  brand: string;
  headline: string;
  description: string;
  highlights: string[];
}

export interface BackendAuthResponse {
  accessToken: string;
  tokenType: string;
  expiresAt?: string;
  refreshToken?: string | null;
  refreshExpiresAt?: string | null;
  hotelId: string;
  userId: string;
  username: string;
  role: string;
  branding?: HotelBranding;
}
