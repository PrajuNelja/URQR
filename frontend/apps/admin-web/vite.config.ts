import { defineConfig } from "vitest/config";
import type { ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

const sharedBackendProxy: Record<string, ProxyOptions> = {
  "/api/v1": {
    target: "http://localhost:8080",
    changeOrigin: true,
    headers: {
      Origin: "http://localhost:5173",
    },
    configure: (proxy) => {
      proxy.on("proxyReq", (proxyReq) => {
        proxyReq.setHeader("origin", "http://localhost:5173");
      });
    },
  },
  "/actuator": {
    target: "http://localhost:8080",
    changeOrigin: true,
  },
  "/connection/websocket": {
    target: "http://localhost:8000",
    ws: true,
    changeOrigin: true,
    headers: {
      Origin: "http://localhost:5173",
    },
    configure: (proxy) => {
      proxy.on("proxyReq", (proxyReq) => {
        proxyReq.setHeader("origin", "http://localhost:5173");
      });
      proxy.on("proxyReqWs", (proxyReq) => {
        proxyReq.setHeader("origin", "http://localhost:5173");
      });
    },
  },
};

export default defineConfig(({ command, mode }) => {
  const isProdBuild = command === "build" && mode !== "test";

  return {
    plugins: [react(), tailwindcss()],

    build: {
      chunkSizeWarningLimit: 3000,
      rollupOptions: {
        external: isProdBuild ? [/^msw(\/.*)?$/] : [],
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/lucide-react")) {
              return "vendor-icons";
            }
            if (id.includes("node_modules/@tanstack")) {
              return "vendor-tanstack";
            }
            if (
              id.includes("node_modules/react-dom") ||
              id.includes("node_modules/react/")
            ) {
              return "vendor-react";
            }
          },
        },
      },
    },

    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        "@urqr/types": fileURLToPath(
          new URL("../../packages/types/ZodSchema/index.ts", import.meta.url),
        ),
        ...(isProdBuild
          ? {
              "msw/browser": fileURLToPath(
                new URL("./src/lib/emptyMswStub.ts", import.meta.url),
              ),
            }
          : {}),
      },
    },

    server: {
      host: "0.0.0.0",
      port: 5175,
      strictPort: true,
      allowedHosts: ["admin.neljatech.in", "localhost", "127.0.0.1"],
      proxy: sharedBackendProxy,
    },

    preview: {
      host: "0.0.0.0",
      port: 4175,
      strictPort: true,
      allowedHosts: ["admin.neljatech.in", "localhost", "127.0.0.1"],
      proxy: sharedBackendProxy,
    },

    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      globals: false,
    },
  };
});
