import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";

import AppRouter from "./AppRouter";
import "./index.css";
import { customerQueryClient } from "./lib/queryClient";

async function bootstrapCustomerApp() {
  const { registerSW } = await import("virtual:pwa-register");
  registerSW({ immediate: true });

  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element not found. Check index.html.");
  }

  createRoot(rootElement).render(
    <StrictMode>
      <QueryClientProvider client={customerQueryClient}>
        <AppRouter />
      </QueryClientProvider>
    </StrictMode>,
  );
}

if (!import.meta.env.VITEST) {
  void bootstrapCustomerApp();
}
