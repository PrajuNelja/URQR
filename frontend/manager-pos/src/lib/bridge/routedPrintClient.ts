import type {
  BridgePrintItem,
  BridgePrintRequest,
} from "./bridgeClient";

export type RoutedKotRequest = Omit<
  BridgePrintRequest,
  "action" | "items" | "openCashDrawer" | "paymentMode"
> & {
  action: "print";
  printJobId: string;
  printerId: string;
  stationId: string;
  documentType: "kot";
  openCashDrawer?: false;
  items: Array<
    BridgePrintItem & {
      modifiers?: string[];
      notes?: string;
    }
  >;
};

export interface RoutedKotResponse {
  success: boolean;
  orderId: string;
  printJobId: string;
  printerId: string;
  status: string;
  queued?: boolean;
  queueId?: string;
  message?: string;
}

interface RoutedPrintOptions {
  url?: string;
  timeoutMs?: number;
  createSocket?: (url: string) => WebSocket;
}

const defaultUrl =
  import.meta.env.VITE_BRIDGE_WS_URL ??
  "ws://127.0.0.1:9101/ws";

export async function printRoutedKot(
  request: RoutedKotRequest,
  options: RoutedPrintOptions = {},
): Promise<RoutedKotResponse> {
  const url = new URL(options.url ?? defaultUrl);

  if (
    !["ws:", "wss:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error("Routed printing requires a local bridge");
  }

  if (
    request.action !== "print" ||
    request.documentType !== "kot" ||
    !request.orderId?.trim() ||
    !request.tenantId?.trim() ||
    !request.printJobId?.trim() ||
    !request.printerId?.trim() ||
    !request.stationId?.trim() ||
    !request.items?.length
  ) {
    throw new Error("Invalid routed KOT request");
  }

  return new Promise<RoutedKotResponse>((resolve, reject) => {
    const socket = (options.createSocket ??
      ((address) => new WebSocket(address)))(url.toString());

    let settled = false;

    const cleanup = () => {
      clearTimeout(timeout);

      try {
        socket.close();
      } catch {
        // The socket may already be closed.
      }
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const timeout = setTimeout(
      () => fail("Routed print response timed out"),
      options.timeoutMs ?? 10_000,
    );

    socket.addEventListener("open", () => {
      if (settled) return;

      try {
        socket.send(
          JSON.stringify({
            ...request,
            openCashDrawer: false,
          }),
        );
      } catch {
        fail("Could not send routed KOT");
      }
    });

    socket.addEventListener("message", (event) => {
      if (settled || typeof event.data !== "string") return;

      let response: RoutedKotResponse;

      try {
        response = JSON.parse(event.data);
      } catch {
        return;
      }

      if (
        !response ||
        response.printJobId !== request.printJobId ||
        response.orderId !== request.orderId ||
        response.printerId !== request.printerId ||
        typeof response.success !== "boolean" ||
        typeof response.status !== "string"
      ) {
        return;
      }

      settled = true;
      cleanup();
      resolve(response);
    });

    socket.addEventListener("error", () =>
      fail("Local print bridge connection failed"),
    );

    socket.addEventListener("close", () =>
      fail("Local print bridge connection closed"),
    );
  });
}