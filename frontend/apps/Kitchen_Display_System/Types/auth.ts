export interface KitchenSession {
  userId: string;
  hotelId: string;
  username: string;
  role: string;
  hotelName: string;
  accessToken: string;
  refreshToken: string | null;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresAt: string;
  refreshToken: string | null;
  refreshExpiresAt: string | null;
  userId: string;
  hotelId: string;
  username: string;
  role: string;
  branding?: {
    hotelName?: string;
    brand?: string;
  } | null;
}

export interface RealtimeTokenResponse {
  connectionToken: string;
  subscriptionToken: string | null;
  channel: string | null;
  kitchenSubscriptionToken: string | null;
  kitchenChannel: string | null;
  catalogSubscriptionToken?: string | null;
  catalogChannel?: string | null;
  chairSubscriptions?: Array<{
    chairCode: string;
    subscriptionToken: string;
    channel: string;
  }>;
  expiresAt: string;
}
