import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { dataDir } from "./store.js";

const tokenFilePath = resolve(dataDir, "api-token");

/**
 * Token for non-extension clients (dashboard proxy, curl, verification scripts).
 * Generated once on first boot and kept out of git by the data/ ignore rule.
 */
function loadToken(): string {
  const fromEnv = process.env.BUGREPLAY_API_TOKEN;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  if (existsSync(tokenFilePath)) {
    const existing = readFileSync(tokenFilePath, "utf8").trim();
    if (existing) return existing;
  }
  const token = randomBytes(32).toString("hex");
  writeFileSync(tokenFilePath, `${token}\n`, { mode: 0o600 });
  return token;
}

export const apiToken = loadToken();
export const tokenPath = tokenFilePath;

const DASHBOARD_ORIGINS = new Set(["http://127.0.0.1:5173", "http://localhost:5173"]);

export interface AuthInput {
  origin?: string;
  client?: string;
  token?: string;
}

export type AuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403; error: string };

function sameToken(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Local API protection.
 * - A request carrying a foreign Origin is refused, so another website cannot
 *   drive the recorder API through the user's browser.
 * - Every request must declare which client it is, which browsers cannot do
 *   cross-origin without a CORS preflight this server never approves.
 * - Dashboard/automation clients must also present the local token.
 * - The extension cannot read local files, so it is identified by its
 *   chrome-extension:// origin instead of the token.
 */
export function authorize(input: AuthInput): AuthResult {
  const origin = input.origin;
  const isExtensionOrigin = typeof origin === "string" && origin.startsWith("chrome-extension://");

  if (origin && !DASHBOARD_ORIGINS.has(origin) && !isExtensionOrigin) {
    return { ok: false, status: 403, error: "origin-not-allowed" };
  }

  if (input.client !== "extension" && input.client !== "dashboard") {
    return { ok: false, status: 403, error: "missing-client-header" };
  }

  if (input.client === "extension") {
    if (origin && !isExtensionOrigin) {
      return { ok: false, status: 403, error: "extension-origin-required" };
    }
    return { ok: true };
  }

  if (!input.token) return { ok: false, status: 401, error: "missing-token" };
  if (!sameToken(input.token, apiToken)) return { ok: false, status: 401, error: "bad-token" };
  return { ok: true };
}
