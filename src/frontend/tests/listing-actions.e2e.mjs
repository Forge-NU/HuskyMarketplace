import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  reportListing,
  loadReports,
  resolveReport,
} from "../lib/reports/service.ts";
import { execFileSync } from "node:child_process";

// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Listing action tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.ACTIONS_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.ACTIONS_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.ACTIONS_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.ACTIONS_TEST_ANON_KEY;
assert.ok(key, "Set ACTIONS_TEST_ANON_KEY to the local public key");
const run = randomUUID().slice(0, 8);
const itemTitle = (number) => `Local saved item ${number} ${run}`;
let checks = 0;
function passed(label) {
  console.log(`PASS ${++checks}: ${label}`);
}
async function student() {
  const client = createClient(api, key, { auth: { persistSession: false } });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `actions_${suffix}@northeastern.edu`;
  const password = `Local-only-${randomUUID()}`;
  const signup = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: "Local actions student" } },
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
      username: `actions_${suffix}`,
      display_name: "Local actions student",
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
  moderator = await student();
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
  const first = await listing(1),
    second = await listing(2);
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
    {
      input: `INSERT INTO private.moderators(user_id) VALUES ('${moderator.user.id}');`,
      stdio: ["pipe", "ignore", "pipe"],
    },
  );
  const buyerPage = await pageFor(buyer),
    ownerPage = await pageFor(owner),
    modPage = await pageFor(moderator);
  await buyerPage.goto(base + `/item/${first}`);
  await buyerPage
    .getByRole("button", { name: "Report listing", exact: true })
    .click();
  await buyerPage
    .getByLabel("Reason", { exact: true })
    .selectOption("Misleading listing");
  await buyerPage
    .getByLabel("Details (optional)", { exact: true })
    .fill("Synthetic local report for review.");
  await buyerPage
    .getByRole("button", { name: "Submit report", exact: true })
    .click();
  await expect(buyerPage.locator("main").getByRole("status")).toContainText(
    "Report saved",
  );
  assert.equal((await loadReports(buyer.client)).count, 1);
  assert.equal((await loadReports(owner.client)).count, 0);
  passed("buyer report persists and remains private from the seller");
  await reportListing(buyer.client, first, "Misleading listing", "");
  assert.equal((await loadReports(buyer.client)).count, 1);
  passed("duplicate open report does not create another row");
  await buyerPage.goto(base + "/moderation");
  await expect(buyerPage.locator("main").getByRole("alert")).toContainText(
    "Moderator access required",
  );
  await assert.rejects(
    resolveReport(
      buyer.client,
      (await loadReports(buyer.client)).items[0].id,
      "remove",
    ),
  );
  passed("ordinary students cannot view or resolve the review queue");
  const firstReport = (await loadReports(buyer.client)).items.find(
    (r) => r.status === "open",
  );
  await modPage.goto(base + "/moderation");
  const firstCard = modPage.locator(`[data-report-id="${firstReport.id}"]`);
  await expect(
    firstCard.getByRole("heading", { name: "Misleading listing", exact: true }),
  ).toBeVisible();
  await firstCard
    .getByRole("button", { name: "Dismiss report", exact: true })
    .click();
  await expect(firstCard).toHaveCount(0);
  assert.equal(
    (
      await owner.client
        .from("listings")
        .select("status")
        .eq("id", first)
        .single()
    ).data.status,
    "approved",
  );
  passed("moderator dismissal leaves the listing unchanged");
  await reportListing(
    buyer.client,
    first,
    "Prohibited item",
    "Second local review case",
  );
  const secondReport = (await loadReports(buyer.client)).items.find(
    (r) => r.status === "open",
  );
  await modPage.reload();
  const secondCard = modPage.locator(`[data-report-id="${secondReport.id}"]`);
  await secondCard
    .getByRole("button", { name: "Remove listing", exact: true })
    .click();
  await secondCard
    .getByRole("button", { name: "Confirm removal", exact: true })
    .click();
  await expect(secondCard).toHaveCount(0);
  assert.equal(
    (
      await owner.client
        .from("listings")
        .select("status")
        .eq("id", first)
        .single()
    ).data.status,
    "blocked",
  );
  assert.equal(
    (await buyer.client.from("listings").select("id").eq("id", first)).data
      .length,
    0,
  );
  passed(
    "reviewed removal blocks the listing without exposing it to other students",
  );
  await ownerPage.goto(base + `/item/${second}`);
  await ownerPage
    .getByRole("button", { name: "Mark as sold", exact: true })
    .click();
  await ownerPage
    .getByRole("button", { name: "Yes, mark sold", exact: true })
    .click();
  await expect(
    ownerPage.getByText("Sold. This item is no longer available.", {
      exact: true,
    }),
  ).toBeVisible();
  const sold = await owner.client
    .from("listings")
    .select("status,is_available,sold_at")
    .eq("id", second)
    .single();
  assert.equal(sold.data.status, "sold");
  assert.equal(sold.data.is_available, false);
  assert.ok(sold.data.sold_at);
  await buyerPage.goto(base + `/item/${second}`);
  await expect(
    buyerPage.getByText("Sold. This item is no longer available.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    buyerPage.getByRole("button", { name: "Mark as sold", exact: true }),
  ).toHaveCount(0);
  passed(
    "only the owner marks sold, with server timestamp and a visible sold state",
  );
  const active = await buyer.client
    .from("listings")
    .select("id")
    .eq("status", "approved")
    .eq("is_available", true)
    .in("id", [first, second]);
  assert.equal(active.data.length, 0);
  passed("removed and sold items leave available Browse results");
  const mobile = await pageFor(buyer, { width: 390, height: 844 });
  await mobile.goto(base + "/reports");
  await expect(
    mobile.getByRole("heading", { name: "My reports.", exact: true }),
  ).toBeVisible();
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const dir = process.env.ACTIONS_TEST_SCREENSHOT_DIR;
  if (dir) {
    await mkdir(dir, { recursive: true });
    await ownerPage.screenshot({ path: join(dir, "sold.jpg"), fullPage: true });
    await mobile.screenshot({
      path: join(dir, "reports-mobile.jpg"),
      fullPage: true,
    });
  }
  passed("report history persists on mobile without horizontal overflow");
  await reportListing(buyer.client, second, "Other", "x".repeat(1000));
  await mobile.reload();
  await expect(
    mobile.getByRole("heading", { name: "Other", exact: true }),
  ).toBeVisible();
  assert.ok(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const require = createRequire(import.meta.url);
  await mobile.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  assert.deepEqual(
    (
      await mobile.evaluate(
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
  passed(
    "maximum-length report details wrap and report controls pass mobile accessibility checks",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
  for (const id of listingIds)
    await owner.client.rpc("delete_listing", { p_id: id });
}
console.log(`${checks} listing action walkthrough checks passed`);
