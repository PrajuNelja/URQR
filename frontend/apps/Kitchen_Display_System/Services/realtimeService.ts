import { Centrifuge } from "centrifuge";
import type { RealtimeTokenResponse } from "../Types/auth";
import { apiClient } from "./apiClient";

export async function subscribeKitchenEvents(
  onEvent: () => void,
  onConnectionChange: (connected: boolean) => void,
): Promise<() => void> {
  const response = await apiClient.get<RealtimeTokenResponse>("/realtime/token");
  const credentials = response.data;
  const subscriptions = credentials.kitchenChannel && credentials.kitchenSubscriptionToken
    ? [{ channel: credentials.kitchenChannel, token: credentials.kitchenSubscriptionToken }]
    : (credentials.chairSubscriptions ?? []).map((chair) => ({
        channel: chair.channel,
        token: chair.subscriptionToken,
      }));
  if (!credentials.connectionToken || subscriptions.length === 0) {
    throw new Error("Kitchen live updates are not configured for this account.");
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const client = new Centrifuge(protocol + "//" + window.location.host + "/connection/websocket", {
    token: credentials.connectionToken,
  });
  const activeChannels = new Set<string>();
  const liveSubscriptions = subscriptions.map(({ channel, token }) => {
    const subscription = client.newSubscription(channel, { token });
    subscription.on("publication", () => onEvent());
    subscription.on("subscribed", () => {
      activeChannels.add(channel);
      onConnectionChange(true);
      onEvent();
    });
    subscription.on("unsubscribed", () => {
      activeChannels.delete(channel);
      onConnectionChange(activeChannels.size > 0);
    });
    subscription.subscribe();
    return subscription;
  });
  client.on("connected", () => onEvent());
  client.on("disconnected", () => {
    activeChannels.clear();
    onConnectionChange(false);
  });
  client.connect();

  return () => {
    onConnectionChange(false);
    liveSubscriptions.forEach((subscription) => subscription.unsubscribe());
    client.disconnect();
  };
}
