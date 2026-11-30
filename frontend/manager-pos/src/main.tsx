
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { registerSW } from "virtual:pwa-register";

import App from "./App";
import "./index.css";
import { queryClient } from "./queryClient";
import { isTauriRuntime } from "./lib/bridge/bridgeClient";

registerSW({ immediate: true });

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found. Check index.html.");
}

if (isTauriRuntime()) {
  window.addEventListener(
    "contextmenu",
    (event) => {
      event.preventDefault();
    },
    true,
  );
}

async function enableMocking() {
  const enableMSW =
    import.meta.env.DEV &&
    import.meta.env.VITE_ENABLE_MSW !== "false" &&
    !isTauriRuntime();

  if (enableMSW) {
    const { worker } = await import("./mocks/browser");

    await worker.start({
      onUnhandledRequest: "warn",
    });

    console.info("[API MODE] Mock backend enabled");
  } else {
    console.info(
      "[API MODE] Live backend:",
      import.meta.env.VITE_API_BASE_URL ||
        "http://localhost:8080/api/v1",
    );
  }
}

enableMocking().then(() => {
  createRoot(rootElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
});
