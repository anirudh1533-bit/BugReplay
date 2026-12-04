import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
const outdir = resolve(root, "dist");

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp(resolve(root, "public/manifest.json"), resolve(outdir, "manifest.json"));

await build({
  entryPoints: [
    resolve(root, "src/background.ts"),
    resolve(root, "src/content.ts"),
    resolve(root, "src/page-bridge.ts"),
  ],
  outdir,
  bundle: true,
  format: "iife",
  target: "chrome114",
  platform: "browser",
  sourcemap: false,
  logLevel: "info",
});

console.log(`extension built -> ${outdir}`);
