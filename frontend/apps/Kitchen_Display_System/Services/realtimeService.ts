import { Centrifuge } from "centrifuge";
import type { RealtimeTokenResponse } from "../Types/auth";
import { apiClient } from "./apiClient";

export async function subscribeKitchenEvents(
  onEvent: (event?: unknown) => void,
  onConnectionChange: (connected: boolean) => void,
): Promise<() => void> {
  let credentialsRequest: Promise<RealtimeTokenResponse> | undefined;
  const fetchCredentials = () => {
    if (!credentialsRequest) {
      credentialsRequest = apiClient.get<RealtimeTokenResponse>("/realtime/token")
        .then((response) => response.data)
        .finally(() => {
          credentialsRequest = undefined;
        });
    }
    return credentialsRequest;
  };

  const credentials = await fetchCredentials();
  const subscriptions = [
    ...(credentials.kitchenChannel && credentials.kitchenSubscriptionToken
      ? [{ channel: credentials.kitchenChannel, token: credentials.kitchenSubscriptionToken }]
      : []),
    ...(credentials.catalogChannel && credentials.catalogSubscriptionToken
      ? [{ channel: credentials.catalogChannel, token: credentials.catalogSubscriptionToken }]
      : []),
    ...(credentials.chairSubscriptions ?? []).map((chair) => ({
      channel: chair.channel,
      token: chair.subscriptionToken,
    })),
  ];
  if (!credentials.connectionToken || subscriptions.length === 0) {
    throw new Error("Kitchen live updates are not configured for this account.");
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const client = new Centrifuge(protocol + "//" + window.location.host + "/connection/websocket", {
    token: credentials.connectionToken,
    getToken: async () => {
      const refreshed = await fetchCredentials();
      if (!refreshed.connectionToken) {
        throw new Error("The realtime endpoint did not return a connection token.");
      }
      return refreshed.connectionToken;
    },
  });
  const activeChannels = new Set<string>();
  const liveSubscriptions = subscriptions.map(({ channel, token }) => {
    const subscription = client.newSubscription(channel, {
      token,
      getToken: async () => {
        const refreshed = await fetchCredentials();
        const chairToken = refreshed.chairSubscriptions?.find((chair) => chair.channel === channel)?.subscriptionToken;
        const subscriptionToken = refreshed.kitchenChannel === channel
          ? refreshed.kitchenSubscriptionToken
          : refreshed.catalogChannel === channel
            ? refreshed.catalogSubscriptionToken
            : chairToken;
        // An empty token tells Centrifuge that this account no longer has access to the channel.
        return subscriptionToken ?? "";
      },
    });
    subscription.on("publication", (publication) => {
      if (channel === credentials.catalogChannel && typeof window !== "undefined") {
        window.dispatchEvent(new Event("urqr:catalog-updated"));
      }
      onEvent(publication.data);
    });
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
