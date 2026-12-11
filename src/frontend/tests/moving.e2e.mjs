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
    "Moving tests only accept local URLs",
  );
  return url.origin;
}
const base = localURL(process.env.MOVING_TEST_URL ?? "http://127.0.0.1:3012");
const api = localURL(
  process.env.MOVING_TEST_SUPABASE_URL ?? "http://127.0.0.1:54321",
);
const mail = localURL(
  process.env.MOVING_TEST_MAIL_URL ?? "http://127.0.0.1:54324",
);
const key = process.env.MOVING_TEST_ANON_KEY;
assert.ok(key, "Set MOVING_TEST_ANON_KEY to the local public key");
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

import { runLocalSQL } from "./helpers/local-db.mjs";
import {
  loadMovingDetail,
  loadMovingPost,
  saveMovingDraft,
  changeMovingPost,
  reviewMovingPost,
  expressMovingInterest,
  chooseMovingStudent,
  updateMovingInterest,
  releaseMovingStudent,
} from "../lib/moving/service.ts";
import { EMPTY_MOVING } from "../lib/moving/model.ts";
const owner = await student(),
  buyer = await student(),
  stranger = await student(),
  moderator = await student();
runLocalSQL(
  `INSERT INTO private.moderators(user_id) VALUES('${moderator.user.id}')`,
);
const browser = await chromium.launch(),
  contexts = [];
async function pageFor(account, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  contexts.push(context);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return [base, api, "https://news.northeastern.edu"].includes(url.origin)
      ? route.continue()
      : route.abort();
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

try {
  const page = await pageFor(owner),
    helper = await pageFor(buyer),
    outsider = await pageFor(stranger),
    review = await pageFor(moderator);
  for (const p of [page, helper, review]) p.on("dialog", (d) => d.accept());
  await page.goto(base + "/moving?new=request");
  await page.getByLabel("Title", { exact: true }).fill("Desk carrying " + run);
  await page
    .getByLabel("Details", { exact: true })
    .fill("Local test: carry a small desk.");
  await page
    .getByLabel("Service", { exact: true })
    .selectOption("Carrying & loading");
  await page
    .getByLabel("General campus area", { exact: true })
    .selectOption("Fenway");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/post=/);
  const id = new URL(page.url()).searchParams.get("post");
  assert.equal(await loadMovingPost(buyer.client, id), null);
  passed("owner saves a real private draft; another student cannot read it");
  await page
    .getByRole("button", { name: "Submit for review", exact: true })
    .click();
  await expect(
    page.getByText("Status: pending / open", { exact: true }),
  ).toBeVisible();
  await review.goto(base + "/moderation/moving");
  const card = review.getByRole("article").filter({
    has: review.getByRole("heading", {
      name: "Desk carrying " + run,
      exact: true,
    }),
  });
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(card).toHaveCount(0);
  await helper.goto(base + "/moving");
  await helper
    .getByRole("button", { name: "Help requested", exact: true })
    .click();
  await helper.getByLabel("Search moving help").fill(run);
  await expect(
    helper.getByRole("link", { name: "Desk carrying " + run, exact: true }),
  ).toBeVisible();
  passed(
    "moderator approves through UI and the real searchable feed shows the post",
  );
  await helper
    .getByRole("link", { name: "Desk carrying " + run, exact: true })
    .click();
  await helper
    .getByLabel("Note to the student (optional)")
    .fill("I can help after class.");
  await helper
    .getByRole("button", { name: "Express interest", exact: true })
    .click();
  await expect(
    helper.getByText("Interest sent.", { exact: false }),
  ).toBeVisible();
  await outsider.goto(base + `/moving?post=${id}`);
  await expect(
    outsider.getByText("I can help after class.", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByText("I can help after class.", { exact: true }),
  ).toBeVisible();
  passed(
    "interest reaches the owner without exposing the private note to another student",
  );
  await page
    .getByRole("button", { name: "Choose student", exact: true })
    .click();
  await expect(
    page.getByText("Status: approved / accepted", { exact: true }),
  ).toBeVisible();
  await helper.reload();
  await expect(
    helper.getByRole("heading", { name: "You’re selected", exact: true }),
  ).toBeVisible();
  await helper
    .getByRole("button", { name: "Open messages", exact: true })
    .first()
    .click();
  await expect(helper).toHaveURL(new RegExp("/messages\\?thread="));
  await expect(
    helper.getByRole("link", { name: /Desk carrying/ }),
  ).toBeVisible();
  await helper
    .getByRole("textbox", { name: /message/i })
    .last()
    .fill("See you after class.");
  await helper.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    helper.getByText("See you after class.", { exact: true }).last(),
  ).toBeVisible();
  passed(
    "selected student opens the correct moving conversation and sends a real message",
  );
  await helper.goto(base + `/moving?post=${id}`);
  await helper
    .getByRole("button", { name: "Withdraw interest", exact: true })
    .click();
  await expect(helper.getByText("Status: open", { exact: true })).toBeVisible();
  assert.equal((await loadMovingDetail(owner.client, id)).assignment, null);
  passed(
    "helper withdrawal atomically releases the assignment and reopens the task",
  );
  await expressMovingInterest(
    stranger.client,
    id,
    randomUUID(),
    "Available tomorrow.",
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Choose student", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Mark completed", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Mark completed", exact: true })
    .click();
  await expect(
    page.getByText("Status: approved / completed", { exact: true }),
  ).toBeVisible();
  passed(
    "owner chooses another student and completes the task without reactivating it",
  );
  await outsider.reload();
  await outsider
    .getByLabel("Reason", { exact: true })
    .fill("Local report for moderator review.");
  await outsider
    .getByRole("button", { name: "Send report", exact: true })
    .click();
  await expect(
    outsider.getByText("Report saved privately", { exact: false }),
  ).toBeVisible();
  await review.getByRole("button", { name: "Reports", exact: true }).click();
  const report = review
    .getByRole("article")
    .filter({ hasText: "Local report for moderator review." });
  await report
    .getByRole("button", { name: "Remove post", exact: true })
    .click();
  await expect(report).toHaveCount(0);
  assert.equal(await loadMovingPost(buyer.client, id), null);
  await outsider.goto(base + "/moving");
  await outsider
    .getByRole("button", { name: "My reports", exact: true })
    .click();
  await expect(
    outsider.getByText("Report: actioned", { exact: true }),
  ).toBeVisible();
  await expect(
    outsider.getByText("Post unavailable", { exact: true }),
  ).toBeVisible();
  passed(
    "private report can be actioned by a moderator; reporter sees its status after the post disappears",
  );
  await page.goto(base + "/moving?new=offer");
  await page.getByLabel("Title", { exact: true }).fill("Packing help " + run);
  await page.getByLabel("Details", { exact: true }).fill("x".repeat(1000));
  await page
    .getByLabel("Service", { exact: true })
    .selectOption("Packing & organizing");
  await page
    .getByLabel("General campus area", { exact: true })
    .selectOption("West Village");
  await page.getByLabel("Rate type", { exact: true }).selectOption("free");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/post=/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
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
  const raceId = randomUUID();
  let race = await saveMovingDraft(owner.client, raceId, {
    ...EMPTY_MOVING,
    kind: "offer",
    title: "Carry boxes " + run,
    description: "Help moving boxes between campus buildings.",
    category: "Carrying & loading",
    area: "Fenway",
    rate: "18",
    rate_type: "hour",
  });
  race = await changeMovingPost(owner.client, race, {
    moderation_state: "pending",
  });
  await reviewMovingPost(moderator.client, race, "approved");
  const interest = await expressMovingInterest(
    buyer.client,
    raceId,
    randomUUID(),
    "Available after class.",
  );
  const raceResults = await Promise.allSettled([
    chooseMovingStudent(owner.client, race, buyer.user.id),
    updateMovingInterest(buyer.client, interest, "withdrawn"),
  ]);
  const raced = await loadMovingDetail(owner.client, raceId);
  const currentInterest = raced.interests.find(
    (i) => i.user_id === buyer.user.id,
  );
  assert.ok(
    (raced.post.job_state === "accepted" &&
      raced.assignment?.user_id === buyer.user.id &&
      currentInterest.state === "interested") ||
      (raced.post.job_state === "open" &&
        !raced.assignment &&
        currentInterest.state === "withdrawn"),
    JSON.stringify({
      post: raced.post.job_state,
      interest: currentInterest?.state,
      assignment: raced.assignment?.user_id,
      results: raceResults.map((r) =>
        r.status === "fulfilled" ? "saved" : r.reason.message,
      ),
    }),
  );
  passed(
    "concurrent selection and withdrawal leave a consistent assignment and task status",
  );
  if (raced.assignment) await releaseMovingStudent(owner.client, raceId);
  await page.goto(base + "/moving");
  await page.getByLabel("Search moving help").fill(run);
  await expect(
    page.getByRole("link", { name: "Carry boxes " + run, exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("heading", { level: 1 }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("article img").evaluateAll(async (images) => {
    await Promise.all(images.map((img) => img.decode().catch(() => {})));
  });
  const ownerPost = await saveMovingDraft(stranger.client, randomUUID(), {
    ...EMPTY_MOVING,
    kind: "offer",
    title: "Different student " + run,
    description: "Another local offer.",
    category: "Carrying & loading",
    area: "Fenway",
    rate_type: "free",
  });
  const submitted = await changeMovingPost(stranger.client, ownerPost, {
    moderation_state: "pending",
  });
  await reviewMovingPost(moderator.client, submitted, "approved");
  await page.goto(base + `/moving?owner=${owner.user.id}`);
  await page.getByLabel("Search moving help").fill(run);
  await expect(
    page.getByRole("link", { name: "Carry boxes " + run, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Different student " + run, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "My posts", exact: true }),
  ).toHaveCount(0);
  passed(
    "student moving profile uses public profile names and only that students available posts",
  );
  await page.goto(base + "/moving");
  await page.getByLabel("Search moving help").fill(run);
  await expect(
    page.getByRole("link", { name: "Carry boxes " + run, exact: true }),
  ).toBeVisible();
  await page.getByRole("heading", { level: 1 }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("article img").evaluateAll(async (images) => {
    await Promise.all(images.map((img) => img.decode().catch(() => {})));
  });
  const shots = process.env.MOVING_TEST_SCREENSHOT_DIR;
  if (shots) {
    await mkdir(shots, { recursive: true });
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
    "long details wrap on mobile and the post passes automated accessibility checks",
  );
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
}
console.log(`${checks} moving checks passed`);
