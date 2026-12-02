import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Message review tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.REVIEW_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.REVIEW_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.REVIEW_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.REVIEW_TEST_ANON_KEY;
assert.ok(key, "Set REVIEW_TEST_ANON_KEY to the local public key");
const run = randomUUID().slice(0, 8);
const itemTitle = (number) => `Local saved item ${number} ${run}`;
let checks = 0;
function passed(label) {
  console.log(`PASS ${++checks}: ${label}`);
}
async function student() {
  const client = createClient(api, key, { auth: { persistSession: false } });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `offers_${suffix}@northeastern.edu`;
  const password = `Local-only-${randomUUID()}`;
  const signup = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: "Local offers student" } },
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
      username: `offers_${suffix}`,
      display_name: "Local offers student",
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

import { execFileSync } from "node:child_process";
import {
  startConversation,
  sendMessage,
  loadInbox,
  setBlocked,
} from "../lib/messages/service.ts";
const owner = await student(),
  buyer = await student(),
  stranger = await student(),
  moderator = await student();
execFileSync(
  "docker",
  [
    "--context",
    "colima-husky-tests",
    "exec",
    "-i",
    "supabase_db_husky-login-final",
    "psql",
    "-X",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `INSERT INTO private.moderators(user_id) VALUES('${moderator.user.id}')`,
  ],
  { stdio: "pipe" },
);
const browser = await chromium.launch(),
  contexts = [],
  listingIds = [];
async function pageFor(account, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  contexts.push(context);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return [base, api].includes(url.origin) ? route.continue() : route.abort();
  });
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
async function listing(number, submit = true) {
  const id = randomUUID();
  listingIds.push(id);
  const category = await owner.client
    .from("categories")
    .select("id")
    .limit(1)
    .single();
  assert.ifError(category.error);
  const saved = await owner.client.rpc("save_listing_draft", {
    p_id: id,
    p_details: {
      title: itemTitle(number),
      description: "Synthetic local listing for saved-item checks.",
      price: number,
      category_id: category.data.id,
      condition: "Good",
      location: "Boston",
    },
  });
  assert.ifError(saved.error);
  if (submit) {
    const photo = `${owner.user.id}/${id}/${randomUUID()}.webp`;
    const bytes = Buffer.from(
      "UklGRk4AAABXRUJQVlA4IEIAAABQBACdASpQAFAAPm02mUmkIqKhIUgAgA2JaQB2AAAT40aNGjRo0aNGjPwAAP7vdtf/52thiCpf/6FGyiaTAAAAAAA=",
      "base64",
    );
    assert.ifError(
      (
        await owner.client.storage
          .from("listing-photos")
          .upload(photo, bytes, { contentType: "image/webp" })
      ).error,
    );
    assert.ifError(
      (
        await owner.client.rpc("attach_listing_photo", {
          p_listing_id: id,
          p_path: photo,
          p_sort_order: 0,
        })
      ).error,
    );
    assert.ifError(
      (await owner.client.rpc("submit_listing", { p_id: id })).error,
    );
  }
  return id;
}

try {
  const id = await listing(20),
    conversation = await startConversation(buyer.client, id);
  await sendMessage(
    owner.client,
    conversation,
    randomUUID(),
    "Reported local message " + run,
    owner.user.id,
  );
  await sendMessage(
    owner.client,
    conversation,
    randomUUID(),
    "Private context " + run,
    owner.user.id,
  );
  const page = await pageFor(buyer),
    review = await pageFor(moderator),
    other = await pageFor(stranger);
  review.on("dialog", (d) => d.accept());
  await page.goto(base + `/messages?thread=${conversation}`);
  await page
    .getByRole("button", { name: "Report message", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Why are you reporting this message?")
    .fill("Local safety review " + run);
  await page.getByRole("button", { name: "Save report", exact: true }).click();
  await expect(page.getByText("Report saved.", { exact: false })).toBeVisible();
  await page
    .getByRole("link", { name: "Your message reports", exact: true })
    .click();
  await expect(
    page.getByText("Status: Waiting for review", { exact: true }),
  ).toBeVisible();
  await other.goto(base + "/messages/reports");
  await expect(
    other.getByText("Local safety review " + run, { exact: true }),
  ).toHaveCount(0);
  passed("student submits a real private report and can see its review status");
  await review.goto(base + "/moderation/messages");
  await expect(
    review.getByText("Reported local message " + run, { exact: true }),
  ).toBeVisible();
  await expect(
    review.getByText("Private context " + run, { exact: true }),
  ).toHaveCount(0);
  assert.equal(
    (
      await moderator.client
        .from("messages")
        .select("id")
        .eq("conversation_id", conversation)
    ).data.length,
    0,
  );
  passed(
    "moderator receives only the reported snapshot without access to the conversation",
  );
  const card = review
    .getByRole("article")
    .filter({ hasText: "Local safety review " + run });
  await card
    .getByRole("button", { name: "Stop conversation", exact: true })
    .click();
  await expect(card).toHaveCount(0);
  await page.goto(base + `/messages?thread=${conversation}`);
  await expect(
    page.getByText("New messages were stopped by moderation.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "New message", exact: true }),
  ).toBeDisabled();
  await assert.rejects(
    sendMessage(
      buyer.client,
      conversation,
      randomUUID(),
      "Must be rejected",
      buyer.user.id,
    ),
  );
  await assert.rejects(
    sendMessage(
      owner.client,
      conversation,
      randomUUID(),
      "Must also be rejected",
      owner.user.id,
    ),
  );
  await expect(
    page.getByText("Private context " + run, { exact: true }).last(),
  ).toBeVisible();
  passed(
    "moderation stops both senders in UI and database while retaining history",
  );
  let thread = (
    await loadInbox(buyer.client, buyer.user.id, 0, conversation)
  )[0];
  await setBlocked(buyer.client, thread, buyer.user.id, true);
  await review
    .getByRole("button", { name: "Stopped conversations", exact: true })
    .click();
  await review
    .locator(`[data-conversation-id="${conversation}"]`)
    .getByRole("button", { name: "Allow messages again", exact: true })
    .click();
  await assert.rejects(
    sendMessage(
      buyer.client,
      conversation,
      randomUUID(),
      "Still personally stopped",
      buyer.user.id,
    ),
  );
  thread = (await loadInbox(buyer.client, buyer.user.id, 0, conversation))[0];
  await setBlocked(buyer.client, thread, buyer.user.id, false);
  await sendMessage(
    buyer.client,
    conversation,
    randomUUID(),
    "After legitimate resumption",
    buyer.user.id,
  );
  passed(
    "lifting moderation does not override either students own stop preference",
  );
  await page.goto(base + "/messages/reports");
  await expect(
    page.getByText("Status: Action taken", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const require = createRequire(import.meta.url);
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  assert.deepEqual(
    (
      await page.evaluate(
        async () =>
          (
            await window.axe.run(document.querySelector("main"), {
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
  const shots = process.env.REVIEW_TEST_SCREENSHOT_DIR;
  if (shots) {
    await mkdir(shots, { recursive: true });
    await page.screenshot({ path: join(shots, "mobile.jpg"), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({
      path: join(shots, "desktop.jpg"),
      fullPage: true,
    });
  }
  passed(
    "report status persists and mobile report history passes overflow and accessibility checks",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
}
console.log(`${checks} message review checks passed`);
