import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { HealthResponse } from "@bugreplay/shared";
import { authorize } from "./auth.js";
import { sessionsRoute } from "./routes/sessions.js";
import { pingSqlite } from "./store.js";

const version = "0.0.0";
const port = Number(process.env.BUGREPLAY_PORT ?? 8787);
const hostname = "127.0.0.1";
const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), "../public");

const app = new Hono();

app.use(
  "*",
  cors({
    origin: ["http://127.0.0.1:5173", "http://localhost:5173"],
  }),
);

app.use("/api/*", async (c, next) => {
  const result = authorize({
    origin: c.req.header("origin"),
    client: c.req.header("x-bugreplay-client"),
    token: c.req.header("x-bugreplay-token"),
  });

  if (!result.ok) return c.json({ error: result.error }, result.status);
  await next();
});

app.get("/health", (c) => {
  const body: HealthResponse = {
    ok: true,
    service: "bugreplay-server",
    version,
    sqlite: pingSqlite(),
    time: new Date().toISOString(),
  };
  return c.json(body);
});

app.route("/api/sessions", sessionsRoute);

app.use("/fixtures/*", serveStatic({ root: publicDir }));

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`bugreplay-server listening on http://${hostname}:${info.port}`);
});
