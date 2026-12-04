import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const API_TARGET = "http://127.0.0.1:8787";
const tokenPath = fileURLToPath(new URL("../server/data/api-token", import.meta.url));

function readToken(): string | null {
  if (!existsSync(tokenPath)) return null;
  const token = readFileSync(tokenPath, "utf8").trim();
  return token || null;
}

/** The dashboard is a browser client, so the proxy adds its identity and token. */
const dashboardProxy = {
  target: API_TARGET,
  configure: (proxy: {
    on: (event: "proxyReq", listener: (request: { setHeader(name: string, value: string): void }) => void) => void;
  }) => {
    proxy.on("proxyReq", (request) => {
      request.setHeader("x-bugreplay-client", "dashboard");
      const token = readToken();
      if (token) request.setHeader("x-bugreplay-token", token);
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/health": API_TARGET,
      "/api": dashboardProxy,
    },
  },
});
