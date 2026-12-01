import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  makeOffer,
  loadOffers,
  respondToOffer,
  loadOfferEvents,
  offerConversation,
} from "../lib/offers/service.ts";

// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Offer tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.OFFERS_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.OFFERS_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.OFFERS_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.OFFERS_TEST_ANON_KEY;
assert.ok(key, "Set OFFERS_TEST_ANON_KEY to the local public key");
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
  const first = await listing(40),
    free = await listing(0);
  const page = await pageFor(buyer),
    sellerPage = await pageFor(owner);
  await page.goto(base + `/item/${first}`);
  await page.getByRole("link", { name: "Make an offer", exact: true }).click();
  await page.getByLabel("Offer amount (USD)", { exact: true }).fill("25");
  await page
    .getByLabel("Note (optional)", { exact: true })
    .fill("Pickup tomorrow?");
  await page.getByRole("button", { name: "Send offer", exact: true }).click();
  await expect(page.getByText("Offer saved.", { exact: false })).toBeVisible();
  const firstOffer = (await loadOffers(buyer.client)).items[0];
  assert.equal(Number(firstOffer.amount), 25);
  assert.equal(firstOffer.state, "pending");
  assert.equal(
    (
      await makeOffer(
        buyer.client,
        firstOffer.id,
        first,
        "25",
        "Pickup tomorrow?",
      )
    ).id,
    firstOffer.id,
  );
  passed(
    "buyer submits a real offer from the listing and retrying its ID does not duplicate it",
  );
  assert.equal((await loadOffers(stranger.client)).count, 0);
  await assert.rejects(
    respondToOffer(stranger.client, firstOffer, stranger.user.id, "accepted"),
  );
  passed("third account cannot read or respond to the negotiation");
  await sellerPage.goto(base + "/offers");
  await sellerPage
    .getByRole("button", { name: "Counter", exact: true })
    .click();
  await sellerPage.getByLabel("Counteroffer (USD)", { exact: true }).fill("30");
  await sellerPage
    .getByLabel("Note (optional)", { exact: true })
    .fill("Thirty works for me.");
  await sellerPage
    .getByRole("button", { name: "Send counteroffer", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Accept", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await assert.rejects(
    respondToOffer(buyer.client, firstOffer, buyer.user.id, "accepted"),
    /changed/,
  );
  passed(
    "seller counters and the buyer cannot overwrite it using an old version",
  );
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm acceptance", exact: true })
    .click();
  await expect(page.getByText("Price agreed.", { exact: false })).toBeVisible();
  assert.equal(
    (
      await owner.client
        .from("listings")
        .select("status,is_available")
        .eq("id", first)
        .single()
    ).data.is_available,
    true,
  );
  passed(
    "acceptance records the agreement without marking sold or taking payment",
  );
  await page
    .getByRole("button", { name: "Offer history", exact: true })
    .click();
  const events = await loadOfferEvents(buyer.client, firstOffer.id);
  assert.deepEqual(
    events.map((e) => e.state),
    ["accepted", "countered", "pending"],
  );
  await expect(
    page.getByRole("region", { name: "Offer history", exact: true }),
  ).toContainText("Pickup tomorrow?");
  passed("proposal and counteroffer history persist after acceptance");
  const rival = await makeOffer(
    stranger.client,
    randomUUID(),
    first,
    "35",
    "Another local offer",
  );
  await assert.rejects(
    respondToOffer(owner.client, rival, owner.user.id, "accepted"),
    /already accepted/,
  );
  passed("the database prevents simultaneous accepted offers for one listing");
  await page
    .getByRole("button", { name: "Cancel agreement", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm withdrawal", exact: true })
    .click();
  await expect
    .poll(async () => (await loadOffers(buyer.client)).items[0].state)
    .toBe("withdrawn");
  assert.equal(
    (await respondToOffer(owner.client, rival, owner.user.id, "accepted"))
      .state,
    "accepted",
  );
  passed("cancelling an agreement releases the listing's accepted-offer slot");
  const thread = await offerConversation(owner.client, rival, owner.user.id);
  assert.ok(thread);
  const participants = await owner.client
    .from("conversations")
    .select("buyer_id,seller_id,listing_id")
    .eq("id", thread)
    .single();
  assert.equal(participants.data.buyer_id, stranger.user.id);
  assert.equal(participants.data.listing_id, first);
  assert.equal(
    (await stranger.client.from("conversations").select("id").eq("id", thread))
      .data.length,
    1,
  );
  passed(
    "seller can open the correct listing-linked conversation with an actual offer buyer",
  );
  await assert.rejects(
    makeOffer(owner.client, randomUUID(), first, "10", ""),
    /own listing/,
  );
  await assert.rejects(
    makeOffer(buyer.client, randomUUID(), free, "10", ""),
    /not available/,
  );
  passed("own listings and free items cannot receive paid offers");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Offer history", exact: true }),
  ).toBeVisible();
  const mobile = await pageFor(buyer, { width: 390, height: 844 });
  await mobile.goto(base + "/offers");
  await expect(
    mobile.getByRole("heading", { name: "Offers.", exact: true }),
  ).toBeVisible();
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const normalListing = await listing(50);
  await makeOffer(
    buyer.client,
    randomUUID(),
    normalListing,
    "20",
    "I can pick this up tomorrow.",
  );
  await page.goto(base + "/offers");
  await mobile.reload();
  await expect(
    page.getByText("I can pick this up tomorrow.", { exact: true }),
  ).toBeVisible();
  await expect(
    mobile.getByText("I can pick this up tomorrow.", { exact: true }),
  ).toBeVisible();
  const dir = process.env.OFFERS_TEST_SCREENSHOT_DIR;
  if (dir) {
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, "desktop.jpg"), fullPage: true });
    await mobile.screenshot({ path: join(dir, "mobile.jpg"), fullPage: true });
  }
  const longListing = await listing(51);
  await makeOffer(
    buyer.client,
    randomUUID(),
    longListing,
    "20",
    "x".repeat(500),
  );
  await mobile.reload();
  await expect(
    mobile.getByText("x".repeat(500), { exact: true }),
  ).toBeVisible();
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const require = createRequire(import.meta.url);
  for (const screen of [page, mobile]) {
    await screen.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
    const issues = await screen.evaluate(async () =>
      (
        await axe.run(document.querySelector("main"), {
          runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
        })
      ).violations.map((v) => v.id),
    );
    assert.deepEqual(issues, []);
  }
  passed(
    "long notes wrap on mobile and offer controls pass desktop/mobile accessibility scans",
  );
  passed(
    "offer history survives reload and works on mobile without horizontal overflow",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
  for (const id of listingIds)
    await owner.client.rpc("delete_listing", { p_id: id });
}
console.log(`${checks} offer walkthrough checks passed`);
