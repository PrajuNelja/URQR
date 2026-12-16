import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { ProxyOptions } from "vite";

const backendCorsOrigin = "http://localhost:5173";

const backendProxy: Record<string, ProxyOptions> = {
  "/api/v1": {
    target: "http://localhost:8080",
    changeOrigin: true,
    headers: { Origin: backendCorsOrigin },
    configure: (proxy) => {
      proxy.on("proxyReq", (proxyRequest) => {
        proxyRequest.setHeader("origin", backendCorsOrigin);
      });
    },
  },
  "/connection/websocket": {
    target: "http://localhost:8000",
    changeOrigin: true,
    ws: true,
    headers: { Origin: backendCorsOrigin },
    configure: (proxy) => {
      proxy.on("proxyReq", (proxyRequest) => {
        proxyRequest.setHeader("origin", backendCorsOrigin);
      });
      proxy.on("proxyReqWs", (proxyRequest) => {
        proxyRequest.setHeader("origin", backendCorsOrigin);
      });
    },
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5176,
    strictPort: true,
    proxy: backendProxy,
  },
  preview: {
    host: "0.0.0.0",
    port: 4176,
    strictPort: true,
    proxy: backendProxy,
  },
});
