import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EMPTY_MOVING, movingFields, movingRate } from "../lib/moving/model.ts";
import {
  loadMovingFeed,
  loadMovingDetail,
  expressMovingInterest,
  saveMovingDraft,
  reviewMovingPost,
} from "../lib/moving/service.ts";
const form = {
  ...EMPTY_MOVING,
  title: "Carrying boxes",
  description: "A local test",
  category: "Carrying & loading",
  area: "Fenway",
  rate: "12.50",
};
test("moving prices preserve cents and free is explicit", () => {
  assert.equal(movingFields(form).rate, 12.5);
  assert.equal(movingFields({ ...form, rate_type: "free", rate: "" }).rate, 0);
  assert.equal(movingRate({ rate: 0, rate_type: "free" }), "Free");
  for (const rate of ["0", "-1", "1.001", "1e2", "Infinity", ""])
    assert.throws(() => movingFields({ ...form, rate }));
});
test("moving draft validates public fields and real calendar dates", () => {
  for (const changes of [
    { kind: "other" },
    { category: "anything" },
    { area: "exact apartment" },
    { title: "x" },
    { description: "" },
    { availability: "x".repeat(101) },
    { scheduled_date: "2026-02-30" },
  ])
    assert.throws(() => movingFields({ ...form, ...changes }));
  assert.equal(
    movingFields({ ...form, scheduled_date: "2028-02-29" }).scheduled_date,
    "2028-02-29",
  );
});
test("moving reads reject invalid filters before a request", async () => {
  for (const changes of [
    { page: 0 },
    { page: 1.1 },
    { q: "x".repeat(101) },
    { owner: "1" },
    { tab: "all" },
  ])
    await assert.rejects(
      loadMovingFeed(
        {},
        { tab: "offer", page: 1, q: "", area: "", category: "", ...changes },
      ),
    );
  await assert.rejects(loadMovingDetail({}, randomUUID(), NaN));
});
test("moving mutations reject invalid identifiers and notes", async () => {
  await assert.rejects(saveMovingDraft({}, "1", form));
  await assert.rejects(
    expressMovingInterest({}, randomUUID(), randomUUID(), "x".repeat(501)),
  );
  await assert.rejects(reviewMovingPost({}, {}, "blocked", ""));
});
