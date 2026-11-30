import type { NotificationType } from "../../../components/Notification/Notification.types";

export interface LoginFeedback {
  isOpen: boolean;
  type: NotificationType;
  message: string;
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
}
