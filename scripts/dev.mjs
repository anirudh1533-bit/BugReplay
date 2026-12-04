import { spawn } from "node:child_process";

const children = [];
let shuttingDown = false;

function launch(label, args) {
  const child = spawn("npm", args, { stdio: "inherit", shell: true });
  child.on("exit", (code) => {
    if (shuttingDown) return;
    console.error(`[dev] ${label} exited with code ${code ?? 0}, stopping the other process`);
    shutdown(code ?? 0);
  });
  children.push({ label, child });
  return child;
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) child.kill();
  setTimeout(() => process.exit(code), 300);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

launch("server", ["run", "dev:server"]);
launch("web", ["run", "dev:web"]);

console.log("[dev] server http://127.0.0.1:8787  |  dashboard http://127.0.0.1:5173");
