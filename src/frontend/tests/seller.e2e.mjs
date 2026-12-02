import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium, expect } from "playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { loadSeller, loadSellerListings } from "../lib/profile/public.ts";
import { saveProfilePhoto } from "../lib/profile/photo.ts";

// All accounts, mail and saves in this walkthrough belong to local Supabase.
function localURL(value) {
  const url = new URL(value);
  assert.ok(
    url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      !url.username &&
      !url.password,
    "Seller tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.SELLER_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.SELLER_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.SELLER_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.SELLER_TEST_ANON_KEY;
assert.ok(key, "Set SELLER_TEST_ANON_KEY to the local public key");
const run = randomUUID().slice(0, 8);
const itemTitle = (number) => `Local saved item ${number} ${run}`;
let checks = 0;
function passed(label) {
  console.log(`PASS ${++checks}: ${label}`);
}
async function student() {
  const client = createClient(api, key, { auth: { persistSession: false } });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `seller_${suffix}@northeastern.edu`;
  const password = `Local-only-${randomUUID()}`;
  const signup = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: "Local seller student" } },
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
      username: `seller_${suffix}`,
      display_name: "Local seller student",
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
  buyer = await student();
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
  const first = await listing(1);
  await listing(2, false);
  const publicName = `Campus Seller ${run}`;
  assert.ifError(
    (
      await owner.client
        .from("profiles")
        .update({
          display_name: publicName,
          bio: "Books and dorm finds.",
          campus_area: "Fenway",
        })
        .eq("user_id", owner.user.id)
    ).error,
  );
  assert.ifError(
    (
      await owner.client.auth.updateUser({
        data: {
          campus: "PRIVATE CAMPUS FIXTURE",
          school_year: "PRIVATE YEAR FIXTURE",
          display_name: "STALE METADATA NAME",
        },
      })
    ).error,
  );
  const photo = new File(
    [
      Buffer.from(
        "UklGRk4AAABXRUJQVlA4IEIAAABQBACdASpQAFAAPm02mUmkIqKhIUgAgA2JaQB2AAAT40aNGjRo0aNGjPwAAP7vdtf/52thiCpf/6FGyiaTAAAAAAA=",
        "base64",
      ),
    ],
    "avatar.webp",
    { type: "image/webp" },
  );
  await saveProfilePhoto(owner.client, owner.user.id, photo);
  const data = await loadSeller(buyer.client, owner.user.id);
  assert.equal(data.display_name, publicName);
  assert.equal(Object.hasOwn(data, "email"), false);
  const listings = await loadSellerListings(owner.client, owner.user.id);
  assert.equal(listings.items.length, 1);
  assert.equal(listings.items[0].id, first);
  passed(
    "public profile reads only public columns and excludes the owner's private draft",
  );
  const page = await pageFor(buyer);
  await page.goto(base + `/seller/${owner.user.id}`);
  await expect(
    page.getByRole("heading", { name: `Meet ${publicName}.`, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Books and dorm finds.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: itemTitle(1), exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: itemTitle(2), exact: true }),
  ).toHaveCount(0);
  const mainText = await page.locator("main").innerText();
  for (const hidden of [
    owner.email,
    "PRIVATE CAMPUS FIXTURE",
    "PRIVATE YEAR FIXTURE",
    "STALE METADATA NAME",
  ])
    assert.equal(mainText.includes(hidden), false);
  await expect(
    page.locator('section[aria-label="Seller profile"] img'),
  ).toBeVisible();
  passed(
    "another verified student sees the public profile and uploaded avatar without private account fields",
  );
  await page.goto(base + `/item/${first}`);
  await page
    .getByRole("link", { name: "View seller profile →", exact: true })
    .click();
  await expect(page).toHaveURL(base + `/seller/${owner.user.id}`);
  passed("listing details link to the correct seller UUID");
  await page.route(api + "/rest/v1/profiles**", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: "Local profile failure" }),
    }),
  );
  await page.reload();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "could not load",
  );
  await expect(
    page.getByRole("heading", { name: "Seller not found.", exact: true }),
  ).toHaveCount(0);
  await page.unroute(api + "/rest/v1/profiles**");
  await page
    .getByRole("button", { name: "Retry profile", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: `Meet ${publicName}.`, exact: true }),
  ).toBeVisible();
  passed(
    "request failures stay distinct from a missing seller and retry successfully",
  );
  const mobile = await pageFor(buyer, { width: 390, height: 844 });
  await mobile.goto(base + `/seller/${owner.user.id}`);
  await expect(
    mobile.getByRole("heading", { name: `Meet ${publicName}.`, exact: true }),
  ).toBeVisible();
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const movingId = randomUUID();
  assert.match(owner.user.id, /^[0-9a-f-]{36}$/);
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
      `BEGIN; SELECT set_config('request.jwt.claims','{"sub":"${owner.user.id}"}',true); INSERT INTO public.moving_posts(id,owner_id,kind,title,description,category,area,rate,rate_type,moderation_state) VALUES('${movingId}','${owner.user.id}','offer','Local seller moving service','Local synthetic service fixture','Carrying & loading','Fenway',18,'hour','approved'); COMMIT;`,
    ],
    { stdio: "pipe" },
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Offering moving help", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View moving help", exact: true }),
  ).toHaveAttribute("href", `/moving?owner=${owner.user.id}`);
  passed(
    "seller moving status comes from an available reviewed post and links to that students services",
  );
  if (process.env.SELLER_TEST_MOVING_ENABLED === "true") {
    await page
      .getByRole("link", { name: "View moving help", exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/moving\\?owner=${owner.user.id}`),
    );
    await expect(
      page.getByRole("heading", {
        name: `Moving help from ${publicName}.`,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: "Local seller moving service",
        exact: true,
      }),
    ).toBeVisible();
    await page.goto(base + `/seller/${owner.user.id}`);
    await expect(
      page.getByRole("heading", { name: `Meet ${publicName}.`, exact: true }),
    ).toBeVisible();
    passed(
      "seller profile opens the real moving page filtered to the correct student",
    );
  }
  assert.ifError(
    (
      await owner.client
        .from("profiles")
        .update({ display_name: "N".repeat(60), bio: "B".repeat(200) })
        .eq("user_id", owner.user.id)
    ).error,
  );
  await mobile.reload();
  await expect(
    mobile.getByRole("heading", {
      name: `Meet ${"N".repeat(60)}.`,
      exact: true,
    }),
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
    "maximum-length public names and bios wrap on mobile and profile controls pass accessibility checks",
  );
  assert.ifError(
    (
      await owner.client
        .from("profiles")
        .update({ display_name: publicName, bio: "Books and dorm finds." })
        .eq("user_id", owner.user.id)
    ).error,
  );
  await mobile.reload();
  await expect(
    mobile.getByRole("heading", { name: `Meet ${publicName}.`, exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: `Meet ${publicName}.`, exact: true }),
  ).toBeVisible();
  const dir = process.env.SELLER_TEST_SCREENSHOT_DIR;
  if (dir) {
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, "desktop.jpg"), fullPage: true });
    await mobile.screenshot({ path: join(dir, "mobile.jpg"), fullPage: true });
  }
  passed("public profile works on desktop and mobile");
  await page.goto(base + `/seller/${randomUUID()}`);
  await expect(
    page.getByRole("heading", { name: "Seller not found.", exact: true }),
  ).toBeVisible();
  await page.goto(base + "/seller/1");
  await page.waitForURL(base + "/demo/seller/1");
  passed(
    "missing sellers and legacy numeric demo links are handled separately",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
  for (const id of listingIds)
    await owner.client.rpc("delete_listing", { p_id: id });
}
console.log(`${checks} seller walkthrough checks passed`);
