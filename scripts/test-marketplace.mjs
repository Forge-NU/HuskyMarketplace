import assert from "node:assert/strict";
import { readFileSync, mkdirSync, createWriteStream } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const frontend = resolve(root, "src/frontend");
const statusPath = process.argv[2];
assert.ok(statusPath, "Pass a local Supabase status JSON file");
const config = JSON.parse(readFileSync(statusPath, "utf8"));
function localOrigin(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password,
    "Tests require local HTTP origins",
  );
  return url.origin;
}
const api = localOrigin(config.API_URL);
const mail = localOrigin(config.MAILPIT_URL ?? config.INBUCKET_URL);
const base = localOrigin(process.env.HUSKY_TEST_URL ?? "http://127.0.0.1:3037");
assert.ok(
  config.ANON_KEY,
  "Local Supabase status must include its public anon key",
);
const output = resolve(
  process.env.HUSKY_TEST_OUTPUT ?? "/tmp/husky-marketplace-tests",
);
mkdirSync(output, { recursive: true });
const env = {
  ...process.env,
  SUPABASE_URL: api,
  SUPABASE_ANON_KEY: config.ANON_KEY,
  DEVICE_VERIFICATION_ENABLED: "true",
  AUTH_TEST_BASE_URL: base,
  AUTH_TEST_API_URL: api,
  AUTH_TEST_MAILBOX_URL: mail,
  AUTH_TEST_ANON_KEY: config.ANON_KEY,
  SELLER_TEST_MOVING_ENABLED: "true",
};
for (const prefix of [
  "SAVED",
  "LISTING",
  "SELLER",
  "ACTIONS",
  "MESSAGES",
  "OFFERS",
  "MOVING",
  "PHOTOS",
  "REVIEW",
  "ROUTES",
  "SEARCH",
]) {
  Object.assign(env, {
    [prefix + "_TEST_URL"]: base,
    [prefix + "_TEST_SUPABASE_URL"]: api,
    [prefix + "_TEST_MAIL_URL"]: mail,
    [prefix + "_TEST_ANON_KEY"]: config.ANON_KEY,
    [prefix + "_TEST_SCREENSHOT_DIR"]: resolve(output, prefix.toLowerCase()),
  });
}
async function command(args) {
  const child = spawn(args[0], args.slice(1), {
    cwd: frontend,
    env,
    stdio: "inherit",
  });
  const [code] = await once(child, "exit");
  assert.equal(code, 0, `${args.join(" ")} failed`);
}
// Do not mistake an already-running app for the test server.
const portCheck = createServer();
await new Promise((resolve, reject) => {
  portCheck.once("error", (cause) =>
    reject(
      new Error("Use an unused local app port for the walkthroughs", { cause }),
    ),
  );
  portCheck.listen(
    Number(new URL(base).port || 80),
    new URL(base).hostname,
    resolve,
  );
});
await new Promise((resolve, reject) =>
  portCheck.close((error) => (error ? reject(error) : resolve())),
);
await command(["npm", "run", "build"]);
const log = createWriteStream(resolve(output, "server.log"));
const server = spawn(
  "npm",
  ["run", "start", "--", "--port", new URL(base).port],
  { cwd: frontend, env, detached: true, stdio: ["ignore", "pipe", "pipe"] },
);
server.stdout.pipe(log);
server.stderr.pipe(log);
try {
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    assert.equal(
      server.exitCode,
      null,
      "The local app exited before it was ready",
    );
    try {
      ready = (await fetch(base + "/login")).ok;
    } catch {
      /* Wait for the local app. */
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(ready, "Local app did not become ready");
  for (const suite of [
    "profile",
    "auth",
    "saved",
    "listings",
    "photos",
    "seller",
    "listing-actions",
    "messages",
    "offers",
    "moving",
    "message-review",
    "marketplace",
    "search",
  ]) {
    console.log(`\nRunning ${suite}`);
    await command([
      "node",
      "--experimental-strip-types",
      `tests/${suite}.e2e.mjs`,
    ]);
  }
} finally {
  if (server.pid) process.kill(-server.pid, "SIGTERM");
  log.end();
}
