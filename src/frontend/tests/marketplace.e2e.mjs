import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { createRequire } from "node:module";
// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Route tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.ROUTES_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.ROUTES_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.ROUTES_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.ROUTES_TEST_ANON_KEY;
assert.ok(key, "Set ROUTES_TEST_ANON_KEY to the local public key");
let checks = 0;
function passed(label) {
  console.log(`PASS ${++checks}: ${label}`);
}
async function student() {
  const client = createClient(api, key, { auth: { persistSession: false } });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `routes_${suffix}@northeastern.edu`;
  const password = `Local-only-${randomUUID()}`;
  const signup = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: "Local route student" } },
  });
  assert.ifError(signup.error);
  let token;
  for (let attempt = 0; attempt < 40; attempt++) {
    const inbox = await fetch(`${mail}/api/v1/messages`).then((r) => r.json());
    const message = inbox.messages.find((m) =>
      m.To.some((to) => to.Address === email),
    );
    if (message) {
      const body = await fetch(`${mail}/api/v1/message/${message.ID}`).then(
        (r) => r.json(),
      );
      token = `${body.Text} ${body.HTML}`.match(/\b\d{8}\b/)?.[0];
      if (token) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(token, "Local signup code arrived in Mailpit");
  const verified = await client.auth.verifyOtp({
    email,
    token,
    type: "signup",
  });
  assert.ifError(verified.error);
  const device = await client.rpc("confirm_device_session", {
    p_token: randomBytes(32).toString("hex"),
    p_remember: false,
  });
  assert.ifError(device.error);
  assert.equal(device.data, true);
  const profile = await client
    .from("profiles")
    .update({
      username: `routes_${suffix}`,
      display_name: "Local route student",
    })
    .eq("user_id", verified.data.user.id);
  assert.ifError(profile.error);
  return {
    client,
    user: verified.data.user,
    session: verified.data.session,
    email,
    password,
  };
}

const account = await student(),
  browser = await chromium.launch(),
  contexts = [];
async function pageFor(account, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  contexts.push(context);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return [base, api].includes(url.origin) ? route.continue() : route.abort();
  });
  if (!account) return context.newPage();
  let cookies = [];
  const ssr = createServerClient(api, key, {
    cookies: {
      getAll: () => cookies,
      setAll: (values) => {
        cookies = values;
      },
    },
  });
  assert.ifError((await ssr.auth.setSession(account.session)).error);
  await context.addCookies(
    cookies.map(({ name, value }) => ({
      name,
      value,
      domain: new URL(base).hostname,
      path: "/",
    })),
  );
  return context.newPage();
}

async function skip(page, path) {
  await page.goto(base + path);
  await expect(
    page.getByRole("link", { name: "Skip to content", exact: true }),
  ).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main-content")).toBeFocused();
  assert.equal(await page.locator("#main-content").count(), 1);
}
try {
  const page = await pageFor(account);
  const paths = [
    "/",
    "/browse",
    "/sell",
    "/my-listings",
    "/saved",
    "/account",
    "/messages",
    "/offers",
    "/moving",
    "/reports",
    "/messages/reports",
    "/moderation",
    "/moderation/moving",
    "/moderation/messages",
    "/terms",
    "/privacy",
    "/safety",
    "/credits",
    `/seller/${account.user.id}`,
    `/item/${randomUUID()}`,
    "/demo/saved",
    "/demo/messages",
    "/demo/moving",
    "/demo/seller/1",
    "/demo/item/1",
  ];
  for (const path of paths) {
    await skip(page, path);
    passed(
      `keyboard skip works on ${path.split("/").slice(0, 2).join("/") || "Home"}`,
    );
  }
  const anonymous = await pageFor(null);
  for (const path of ["/login", "/signup", "/forgot-password"]) {
    await skip(anonymous, path);
    assert.equal(new URL(anonymous.url()).pathname, path);
    passed(`keyboard skip works on ${path}`);
  }
  const require = createRequire(import.meta.url);
  await anonymous.addScriptTag({
    path: require.resolve("axe-core/axe.min.js"),
  });
  assert.deepEqual(
    (
      await anonymous.evaluate(
        async () =>
          (
            await window.axe.run(document, {
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21aa"],
              },
            })
          ).violations,
      )
    ).map((v) => v.id),
    [],
  );
  passed(
    "shared sign-in navigation and password-help controls pass a whole-page accessibility scan",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
}
console.log(`${checks} marketplace route checks passed`);
