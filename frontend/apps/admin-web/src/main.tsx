import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { isMockApiEnabled } from "./lib/apiClient";
import { initOptionalSentry } from "./lib/sentry";
import "./index.css";

async function bootstrap() {
  initOptionalSentry("admin-web");
  if (import.meta.env.DEV && isMockApiEnabled()) {
    try {
      const { worker } = await import("./mocks/browser");
      await worker.start({
        onUnhandledRequest: "bypass",
      });
    } catch {
      // Proceed even if service worker registration is skipped
    }
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();
