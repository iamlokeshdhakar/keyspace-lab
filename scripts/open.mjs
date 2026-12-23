/**
 * Starts the site and opens it in the browser: npm run open
 * It checks Node.js, looks for a free port from 3000 on, builds the lessons and starts Next.js.
 * SITE_NO_BROWSER=1 starts it without opening a browser.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { createRequire } from "node:module";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 9)) {
  console.error(`This site needs Node.js 20.9 or newer. You have ${process.versions.node}. Get the current version from https://nodejs.org`);
  process.exit(1);
}
if (!existsSync("node_modules/next")) {
  console.error("Something is missing. Type: npm install");
  process.exit(1);
}
const free = (port) =>
  new Promise((ok) => {
    const s = createServer().once("error", () => ok(false));
    s.listen(port, () => s.close(() => ok(true)));
  });
let port = Number(process.env.PORT) || 3000;
while (!(await free(port))) port++;

const built = spawnSync(process.execPath, ["scripts/build-content.mjs"], { stdio: "inherit" });
if (built.status) process.exit(built.status);
const url = `http://localhost:${port}`;
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const site = spawn(process.execPath, [next, "dev", "-p", String(port)], { stdio: "inherit" });
site.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => site.kill(s));

for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 500));
  const ok = await fetch(url).then((r) => r.ok, () => false);
  if (!ok) continue;
  console.log(`\n  Keyspace Lab is ready: ${url}\n  Leave this window open while you use it.\n`);
  if (!process.env.SITE_NO_BROWSER) {
    const [cmd, ...args] = process.platform === "win32" ? ["cmd", "/c", "start", "", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
  break;
}
