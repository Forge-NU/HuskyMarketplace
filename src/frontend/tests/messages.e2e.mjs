import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  startConversation,
  loadInbox,
  loadMessages,
  sendMessage,
  readMessages,
  setBlocked,
  reportMessage,
} from "../lib/messages/service.ts";

// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Messages tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.MESSAGES_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.MESSAGES_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.MESSAGES_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.MESSAGES_TEST_ANON_KEY;
assert.ok(key, "Set MESSAGES_TEST_ANON_KEY to the local public key");
const run = randomUUID().slice(0, 8);
const itemTitle = (number) => `Local saved item ${number} ${run}`;
let checks = 0;
function passed(label) {
  console.log(`PASS ${++checks}: ${label}`);
}
async function student() {
  const client = createClient(api, key, { auth: { persistSession: false } });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `message_${suffix}@northeastern.edu`;
  const password = `Local-only-${randomUUID()}`;
  const signup = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: "Local message student" } },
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
      username: `message_${suffix}`,
      display_name: "Local message student",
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

const owner = await student(),
  buyer = await student(),
  stranger = await student();
const browser = await chromium.launch();
const contexts = [],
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
      description: "Synthetic local listing for messaging checks.",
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
  const first = await listing(1),
    second = await listing(2);
  const [thread, same] = await Promise.all([
    startConversation(buyer.client, first),
    startConversation(buyer.client, first),
  ]);
  assert.equal(thread, same);
  passed("concurrent contact attempts open one conversation");
  const sentId = randomUUID();
  const sent = await sendMessage(
    buyer.client,
    thread,
    sentId,
    "Is this still available?",
    buyer.user.id,
  );
  assert.equal(
    (
      await sendMessage(
        buyer.client,
        thread,
        sentId,
        "Is this still available?",
        buyer.user.id,
      )
    ).id,
    sent.id,
  );
  assert.equal((await loadMessages(owner.client, thread)).length, 1);
  passed("retrying the same send does not duplicate a delivered message");
  assert.equal((await loadInbox(stranger.client, stranger.user.id)).length, 0);
  assert.equal((await loadMessages(stranger.client, thread)).length, 0);
  await assert.rejects(
    sendMessage(
      stranger.client,
      thread,
      randomUUID(),
      "Intrusion",
      stranger.user.id,
    ),
  );
  passed("third account cannot read or send to someone else's conversation");
  await assert.rejects(startConversation(owner.client, first), /your listing/);
  passed("seller cannot start a conversation with themselves");
  const thread2 = await startConversation(buyer.client, second);
  const page = await pageFor(buyer),
    sellerPage = await pageFor(owner);
  await page.goto(base + `/messages?thread=${thread}`);
  const conversation = page.getByRole("region", {
    name: "Selected conversation",
  });
  await expect(
    conversation.getByText("Is this still available?", { exact: true }),
  ).toBeVisible();
  await expect(
    conversation.getByRole("link", { name: /Local saved item 1/ }),
  ).toHaveAttribute("href", `/item/${first}`);
  passed("real inbox opens the listing-linked message history");
  await sellerPage.goto(base + "/messages");
  await sellerPage
    .getByRole("button", { name: new RegExp(itemTitle(1)) })
    .click();
  await expect(
    sellerPage
      .getByRole("log")
      .getByText("Is this still available?", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => (await loadMessages(buyer.client, thread))[0].is_read)
    .toBe(true);
  passed("recipient opening the conversation creates a real read receipt");
  await sellerPage
    .getByLabel("New message", { exact: true })
    .fill("Yes! Pickup at Curry?");
  await sellerPage.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    conversation.getByText("Yes! Pickup at Curry?", { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  passed("seller reply reaches the buyer through local Supabase");
  await page.reload();
  await expect(
    conversation.getByText("Yes! Pickup at Curry?", { exact: true }),
  ).toBeVisible();
  passed("history survives reloading the browser");
  await page.route(api + "/rest/v1/rpc/message_inbox", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: "Local inbox failure" }),
    }),
  );
  await page.reload();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Your inbox could not load",
  );
  await expect(
    page.getByRole("heading", { name: "Inbox unavailable.", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("No conversations yet.", { exact: false }),
  ).toHaveCount(0);
  await page.unroute(api + "/rest/v1/rpc/message_inbox");
  await page.getByRole("button", { name: "Retry inbox", exact: true }).click();
  await expect(
    conversation.getByText("Yes! Pickup at Curry?", { exact: true }),
  ).toBeVisible();
  passed(
    "failed inbox load shows an error rather than a false empty state, and retries",
  );
  await page.route(api + "/rest/v1/messages**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ message: "Local history failure" }),
        })
      : route.continue(),
  );
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Messages could not load",
    { timeout: 15000 },
  );
  await expect(
    conversation.getByText("Yes! Pickup at Curry?", { exact: true }),
  ).toBeVisible();
  await page.unroute(api + "/rest/v1/messages**");
  await page
    .getByRole("button", { name: "Retry messages", exact: true })
    .click();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  passed("failed background history refresh keeps sent messages and recovers");

  let failSend = true;
  await page.route(api + "/rest/v1/messages**", async (route) => {
    if (failSend && route.request().method() === "POST")
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ message: "Local failure fixture" }),
      });
    return route.continue();
  });
  await page
    .getByLabel("New message", { exact: true })
    .fill("I can come at four.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Could not confirm delivery",
    { timeout: 20000 },
  );
  await expect(page.getByLabel("New message", { exact: true })).toHaveValue(
    "I can come at four.",
  );
  await expect(
    conversation.getByText("Yes! Pickup at Curry?", { exact: true }),
  ).toBeVisible();
  failSend = false;
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    conversation.getByText("I can come at four.", { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await page.unroute(api + "/rest/v1/messages**");
  passed(
    "failed sends retain the draft and sent history, then retry successfully",
  );
  await page
    .getByRole("button", { name: "Stop messages", exact: true })
    .click();
  await expect(page.getByLabel("New message", { exact: true })).toBeDisabled();
  await assert.rejects(
    sendMessage(
      owner.client,
      thread,
      randomUUID(),
      "Blocked reply",
      owner.user.id,
    ),
  );
  await page
    .getByRole("button", { name: "Resume messages", exact: true })
    .click();
  await expect(page.getByLabel("New message", { exact: true })).toBeEnabled();
  passed(
    "stopping messages blocks both participants at the database and can be resumed",
  );
  await page
    .getByRole("button", { name: "Report message", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Why are you reporting this message?")
    .fill("Local safety test only");
  await page.getByRole("button", { name: "Save report", exact: true }).click();
  await expect(page.locator("main").getByRole("status")).toContainText(
    "Report saved",
  );
  const reports = await buyer.client.from("message_reports").select("id");
  assert.ifError(reports.error);
  assert.equal(reports.data.length, 1);
  assert.equal(
    (await owner.client.from("message_reports").select("id")).data.length,
    0,
  );
  passed(
    "participant reports persist and stay private from the reported person",
  );
  await sendMessage(
    buyer.client,
    thread2,
    randomUUID(),
    "Second listing",
    buyer.user.id,
  );
  assert.equal((await loadInbox(owner.client, owner.user.id))[0].id, thread2);
  await sendMessage(
    owner.client,
    thread,
    randomUUID(),
    "First listing again",
    owner.user.id,
  );
  assert.equal((await loadInbox(buyer.client, buyer.user.id))[0].id, thread);
  passed("new activity moves the correct conversation to the top");
  // Local-only history fixtures. Older dates let this test cover pagination
  // without waiting six minutes for the separately tested send limit.
  const third = await listing(3);
  const historyThread = await startConversation(buyer.client, third);
  const sql = `select set_config('request.jwt.claims','${JSON.stringify({ sub: buyer.user.id, role: "authenticated", session_id: JSON.parse(Buffer.from(buyer.session.access_token.split(".")[1], "base64url").toString()).session_id })}',false);
    DO $$ DECLARE message_id uuid; BEGIN FOR n IN 1..55 LOOP
      message_id := gen_random_uuid();
      INSERT INTO public.messages(id,conversation_id,sender_id,content) VALUES (message_id,'${historyThread}','${buyer.user.id}','History fixture ' || n);
      UPDATE public.messages SET created_at=now()-interval '1 day'+n*interval '1 second' WHERE id=message_id;
    END LOOP; END $$;`;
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
    ],
    { input: sql, stdio: ["pipe", "ignore", "pipe"] },
  );
  await sellerPage.goto(base + `/messages?thread=${historyThread}`);
  await expect(
    sellerPage
      .getByRole("log")
      .getByText("History fixture 55", { exact: true }),
  ).toBeVisible();
  await expect(
    sellerPage.getByRole("log").getByText("History fixture 1", { exact: true }),
  ).toHaveCount(0);
  await sellerPage
    .getByRole("button", { name: "Older messages", exact: true })
    .click();
  await expect(
    sellerPage.getByRole("log").getByText("History fixture 1", { exact: true }),
  ).toBeVisible();
  await expect(
    sellerPage.getByRole("button", { name: "Older messages", exact: true }),
  ).toHaveCount(0);
  const allHistory = await owner.client
    .from("messages")
    .select("is_read")
    .eq("conversation_id", historyThread);
  assert.ifError(allHistory.error);
  assert.equal(allHistory.data.length, 55);
  await expect
    .poll(
      async () =>
        (
          await owner.client
            .from("messages")
            .select("id")
            .eq("conversation_id", historyThread)
            .eq("is_read", false)
        ).data.length,
    )
    .toBe(0);
  passed(
    "older history loads without gaps or duplicates and marks displayed incoming messages read",
  );
  const mobile = await pageFor(buyer, { width: 390, height: 844 });
  await mobile.goto(base + `/messages?thread=${thread}`);
  await expect(mobile.getByLabel("New message", { exact: true })).toBeVisible();
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const dir = process.env.MESSAGES_TEST_SCREENSHOT_DIR;
  if (dir) {
    await page.goto(base + `/messages?thread=${thread}`);
    await expect(
      page.getByRole("log").getByText("I can come at four.", { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, "desktop.jpg"), fullPage: true });
    await mobile.screenshot({ path: join(dir, "mobile.jpg"), fullPage: true });
  }
  const require = createRequire(import.meta.url);
  for (const screen of [page, mobile]) {
    await screen.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
    const violations = await screen.evaluate(async () =>
      (
        await axe.run(document.querySelector("main"), {
          runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
        })
      ).violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        targets: v.nodes.map((n) => n.target),
      })),
    );
    assert.deepEqual(violations, []);
  }
  passed(
    "desktop and mobile retain the existing layout with no horizontal overflow",
  );
  passed(
    "message content and controls pass desktop and mobile accessibility scans",
  );
  assert.ifError(
    (await owner.client.rpc("delete_listing", { p_id: first })).error,
  );
  await page.reload();
  await expect(
    conversation.getByText(
      "Listing unavailable. Your conversation history is still here.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("New message", { exact: true })).toBeDisabled();
  await expect(
    conversation.getByText("Is this still available?", { exact: true }),
  ).toBeVisible();
  passed("deleting a listing preserves history and closes sending");
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
  for (const id of listingIds)
    await owner.client.rpc("delete_listing", { p_id: id });
}
console.log(`${checks} messaging walkthrough checks passed`);
