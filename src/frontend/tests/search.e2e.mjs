import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Search tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.SEARCH_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.SEARCH_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.SEARCH_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.SEARCH_TEST_ANON_KEY;
assert.ok(key, "Set SEARCH_TEST_ANON_KEY to the local public key");
const run = randomUUID().slice(0, 8);
const itemTitle = (number) => `Desk ${number} ${run}`;
let checks = 0;
function passed(label) {
  console.log(`PASS ${++checks}: ${label}`);
}
async function student() {
  const client = createClient(api, key, { auth: { persistSession: false } });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `search_${suffix}@northeastern.edu`;
  const password = `Local-only-${randomUUID()}`;
  const signup = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: "Local search student" } },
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
      username: `search_${suffix}`,
      display_name: "Local search student",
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

import { markSold } from "../lib/reports/service.ts";
import { deleteListing } from "../lib/listings/service.ts";
const owner = await student(),
  buyer = await student(),
  browser = await chromium.launch(),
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
async function listing(number, options = {}) {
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
      category_id: options.category ?? category.data.id,
      condition: options.condition ?? "Good",
      location: "Boston",
    },
  });
  assert.ifError(saved.error);
  if (options.submit !== false) {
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
  const categories = await owner.client
    .from("categories")
    .select("id,name")
    .order("name");
  assert.ifError(categories.error);
  assert.ok(categories.data.length >= 2);
  const [a, b] = categories.data;
  const ten = await listing(10, { category: a.id }),
    twenty = await listing(20, { category: a.id, condition: "Like new" }),
    five = await listing(5, { category: b.id }),
    free = await listing(0, { category: b.id }),
    draft = await listing(15, { category: a.id, submit: false }),
    sold = await listing(30, { category: a.id });
  await markSold(owner.client, sold);
  const page = await pageFor(buyer),
    main = page.locator("main"),
    links = main.locator('article a[href^="/item/"]:not([aria-label])');
  await page.goto(base + `/browse?q=${run}`);
  await expect(links).toHaveCount(4);
  await expect(main.locator(`a[href="/item/${draft}"]`).last()).toHaveCount(0);
  await expect(main.locator(`a[href="/item/${sold}"]`).last()).toHaveCount(0);
  passed(
    "real keyword search includes approved available listings and excludes drafts and sold items",
  );
  await page
    .getByLabel("Search campus listings", { exact: true })
    .fill(`Desk 20 ${run}`);
  await main.getByRole("button", { name: "Search", exact: true }).click();
  await expect(links).toHaveCount(1);
  await expect(main.locator(`a[href="/item/${twenty}"]`).last()).toBeVisible();
  passed("search form uses the stored English search vector");
  await page.getByLabel("Search campus listings", { exact: true }).fill(run);
  await main.getByRole("button", { name: "Search", exact: true }).click();
  await expect(links).toHaveCount(4);
  await main.locator("summary").click();
  await main
    .getByRole("combobox", { name: /^Category/ })
    .selectOption(a.name.toLowerCase());
  await main.getByRole("combobox", { name: /^Condition/ }).selectOption("Good");
  await main.getByRole("spinbutton", { name: /Minimum/ }).fill("1");
  await main.getByRole("spinbutton", { name: /Maximum/ }).fill("15");
  await main
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(links).toHaveCount(1);
  await expect(main.locator(`a[href="/item/${ten}"]`).last()).toBeVisible();
  passed(
    "category, condition and price bounds combine in the actual database query",
  );
  await main
    .getByRole("button", { name: `Remove ${a.name}`, exact: true })
    .click();
  await expect(links).toHaveCount(2);
  assert.equal(new URL(page.url()).searchParams.get("cat"), null);
  await expect(main.locator(`a[href="/item/${five}"]`).last()).toBeVisible();
  passed("removing one chip preserves the other filters");
  await main
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(links).toHaveCount(4);
  await main.locator("summary").click();
  await main.getByRole("button", { name: "Free", exact: true }).click();
  await main
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(links).toHaveCount(1);
  await expect(main.locator(`a[href="/item/${free}"]`).last()).toBeVisible();
  assert.equal(new URL(page.url()).searchParams.get("min"), "0");
  assert.equal(new URL(page.url()).searchParams.get("max"), "0");
  passed("Free is a zero-price range across categories");
  await main
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(links).toHaveCount(4);
  await main
    .getByRole("combobox", { name: "Sort by", exact: true })
    .selectOption("priceAsc");
  await expect
    .poll(() =>
      links.evaluateAll((nodes) => nodes.map((n) => new URL(n.href).pathname)),
    )
    .toEqual([free, five, ten, twenty].map((id) => `/item/${id}`));
  await main
    .getByRole("combobox", { name: "Sort by", exact: true })
    .selectOption("priceDesc");
  await expect
    .poll(() =>
      links.evaluateAll((nodes) => nodes.map((n) => new URL(n.href).pathname)),
    )
    .toEqual([twenty, ten, five, free].map((id) => `/item/${id}`));
  await page.goBack();
  await expect(
    main.getByRole("combobox", { name: "Sort by", exact: true }),
  ).toHaveValue("priceAsc");
  await page.reload();
  await expect(
    main.getByRole("combobox", { name: "Sort by", exact: true }),
  ).toHaveValue("priceAsc");
  passed("price sorting is correct and survives browser Back and refresh");
  const before = page.url();
  await main.locator("summary").click();
  await main.getByRole("spinbutton", { name: /Minimum/ }).fill("50");
  await main.getByRole("spinbutton", { name: /Maximum/ }).fill("10");
  await main
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  assert.equal(page.url(), before);
  assert.match(
    await main
      .getByRole("spinbutton", { name: /Maximum/ })
      .evaluate((input) => input.validationMessage),
    /Maximum price/,
  );
  await main.getByRole("spinbutton", { name: /Maximum/ }).fill("60");
  await main
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    main.getByRole("heading", { name: "No finds just yet.", exact: true }),
  ).toBeVisible();
  passed(
    "invalid ranges stay in the form and genuine empty results show useful recovery controls",
  );
  let missingCount = true;
  await page.route(api + "/rest/v1/listings?**", async (route) => {
    if (missingCount) {
      missingCount = false;
      const response = await route.fetch();
      const headers = response.headers();
      delete headers["content-range"];
      return route.fulfill({ response, headers });
    }
    return route.continue();
  });
  await page.goto(base + `/browse?q=${run}`);
  await expect(main.getByRole("alert")).toContainText(
    "Could not load listings",
  );
  await expect(
    main.getByRole("heading", { name: "No finds just yet.", exact: true }),
  ).toHaveCount(0);
  await page.unroute(api + "/rest/v1/listings?**");
  await main.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(links).toHaveCount(4);
  passed("missing result metadata stays an error and retries to real results");
  for (let n = 100; n < 122; n++) await listing(n, { category: a.id });
  await page.reload();
  await expect(links).toHaveCount(24);
  await main.getByRole("button", { name: "Next", exact: true }).click();
  await expect(links).toHaveCount(2);
  assert.equal(new URL(page.url()).searchParams.get("page"), "2");
  await main
    .getByRole("combobox", { name: "Sort by", exact: true })
    .selectOption("priceAsc");
  await expect(links).toHaveCount(24);
  assert.equal(new URL(page.url()).searchParams.get("page"), null);
  passed(
    "real pagination loads the remaining rows and changing sort returns to the first page",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await main.locator("summary").click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.keyboard.press("Escape");
  await expect(main.locator("summary")).toBeFocused();
  passed(
    "mobile filters fit the viewport and Escape returns focus to their control",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
  for (const id of listingIds)
    await deleteListing(owner.client, id).catch(() => {});
}
console.log(`${checks} search walkthrough checks passed`);
