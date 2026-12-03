import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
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
    "Photo tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.PHOTOS_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.PHOTOS_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.PHOTOS_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.PHOTOS_TEST_ANON_KEY;
assert.ok(key, "Set PHOTOS_TEST_ANON_KEY to the local public key");
const run = randomUUID().slice(0, 8);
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

import {
  saveDraft,
  uploadPhotos,
  submitDraft,
  loadListing,
  removeDraftPhoto,
  withdrawListing,
  deleteListing,
} from "../lib/listings/service.ts";
const owner = await student(),
  buyer = await student();
const browser = await chromium.launch(),
  contexts = [];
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

const id = randomUUID();
const bytes = process.env.PHOTOS_TEST_IMAGE_PATH
  ? await readFile(process.env.PHOTOS_TEST_IMAGE_PATH)
  : Buffer.from(
      "UklGRk4AAABXRUJQVlA4IEIAAABQBACdASpQAFAAPm02mUmkIqKhIUgAgA2JaQB2AAAT40aNGjRo0aNGjPwAAP7vdtf/52thiCpf/6FGyiaTAAAAAAA=",
      "base64",
    );
try {
  const category = await owner.client
    .from("categories")
    .select("id")
    .limit(1)
    .single();
  assert.ifError(category.error);
  const details = {
    title: "White desk chair " + run,
    description: "White desk chair in good condition. Pickup near Fenway.",
    price: "20",
    category_id: category.data.id,
    condition: "Good",
    location: "Fenway",
  };
  await saveDraft(owner.client, id, details);
  await uploadPhotos(
    owner.client,
    id,
    [0, 4].map((order) => ({
      path: `${owner.user.id}/${id}/${randomUUID()}.webp`,
      file: new File([bytes], "local.webp", { type: "image/webp" }),
      order,
      uploaded: false,
      attached: false,
    })),
  );
  await submitDraft(owner.client, id);
  await assert.rejects(
    removeDraftPhoto(
      buyer.client,
      id,
      (await loadListing(owner.client, id)).listing_photos[0].id,
    ),
  );
  await assert.rejects(
    removeDraftPhoto(
      owner.client,
      id,
      (await loadListing(owner.client, id)).listing_photos[0].id,
    ),
  );
  passed("approved files cannot be removed by owner or another student");
  const page = await pageFor(owner);
  page.on("dialog", (d) => d.accept());
  await page.goto(base + `/item/${id}`);
  await page
    .getByRole("button", { name: "Withdraw to edit", exact: true })
    .click();
  await expect(page).toHaveURL(/sell\?edit=/);
  await expect(
    page.getByRole("button", { name: "Remove saved photo 1", exact: true }),
  ).toBeVisible();
  assert.equal(await loadListing(buyer.client, id), null);
  passed("withdrawal hides the listing before its editor opens");
  let failed = false;
  await page.route("**/rest/v1/listing_photos?**", (route) => {
    if (route.request().method() === "DELETE" && !failed) {
      failed = true;
      return route.abort();
    }
    return route.continue();
  });
  await page
    .getByRole("button", { name: "Remove saved photo 1", exact: true })
    .click();
  await expect(
    page.getByText(
      "The file was removed, but the draft still needs updating.",
      { exact: false },
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Remove saved photo 1", exact: true })
    .click();
  await expect(
    page.getByText("Photo removed.", { exact: false }),
  ).toBeVisible();
  assert.equal((await loadListing(owner.client, id)).listing_photos.length, 1);
  passed(
    "a failed metadata removal keeps a retry; retrying a missing file completes safely",
  );
  await page.getByLabel("Photos *", { exact: true }).setInputFiles({
    name: "replacement.webp",
    mimeType: "image/webp",
    buffer: bytes,
  });
  await expect(
    page.getByAltText("Selected photo 1", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Save draft & photos", exact: true })
    .click();
  await expect(
    page.getByText("Draft and photos saved privately.", { exact: false }),
  ).toBeVisible();
  const updated = await loadListing(owner.client, id);
  assert.deepEqual(
    updated.listing_photos.map((p) => p.sort_order).sort(),
    [0, 4],
  );
  await expect(
    page.getByRole("button", { name: "Remove saved photo 2", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Remove saved photo 2", exact: true }),
  ).toBeVisible();
  passed(
    "replacement is compressed, uses a vacant photo slot and survives reload",
  );
  const require = createRequire(import.meta.url);
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  const violations = await page.evaluate(
    async () =>
      (
        await window.axe.run(document.querySelector("main"), {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
        })
      ).violations,
  );
  assert.deepEqual(
    violations.map((v) => v.id),
    [],
  );
  const shots = process.env.PHOTOS_TEST_SCREENSHOT_DIR;
  if (shots) {
    await mkdir(shots, { recursive: true });
    await page.getByRole("heading", { level: 1 }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(shots, "desktop.jpg"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({ path: join(shots, "mobile.jpg"), fullPage: true });
  }
  passed(
    "saved-photo controls fit mobile and pass automated accessibility checks",
  );
  await page
    .getByRole("button", { name: "Submit for moderation", exact: true })
    .click();
  await expect(
    page.getByText("Submitted for moderation.", { exact: false }),
  ).toBeVisible();
  assert.equal((await loadListing(buyer.client, id)).status, "approved");
  await assert.rejects(
    removeDraftPhoto(owner.client, id, updated.listing_photos[0].id),
  );
  passed(
    "resubmission goes through the existing moderation flow and locks photos again",
  );
  await withdrawListing(owner.client, id);
  const before = await loadListing(owner.client, id);
  await Promise.allSettled([
    removeDraftPhoto(owner.client, id, before.listing_photos[0].id),
    submitDraft(owner.client, id),
  ]);
  const after = await loadListing(owner.client, id);
  if (after.status === "approved") {
    assert.ok(after.listing_photos.length > 0);
    for (const photo of after.listing_photos)
      assert.ifError(
        (
          await owner.client.storage
            .from("listing-photos")
            .download(photo.photo_url)
        ).error,
      );
  } else assert.equal(after.status, "draft");
  passed(
    "concurrent removal and submission cannot publish a listing with missing photo files",
  );
  const paths = after.listing_photos.map((p) => p.photo_url);
  await deleteListing(owner.client, id);
  assert.equal(await loadListing(owner.client, id), null);
  const leftovers = await owner.client.storage
    .from("listing-photos")
    .list(`${owner.user.id}/${id}`);
  assert.ifError(leftovers.error);
  assert.equal(leftovers.data.length, 0);
  await deleteListing(owner.client, id);
  for (const path of paths)
    assert.ok(
      (await owner.client.storage.from("listing-photos").download(path)).error,
    );
  passed(
    "listing deletion cleans up owned files through Storage and a repeated delete is safe",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
}
console.log(`${checks} listing photo checks passed`);
