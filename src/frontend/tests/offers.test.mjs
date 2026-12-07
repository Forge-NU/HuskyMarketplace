import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  offerAmount,
  makeOffer,
  loadOffers,
  loadOfferEvents,
  respondToOffer,
} from "../lib/offers/service.ts";
test("offer amounts use positive cents without silently rounding", () => {
  assert.equal(offerAmount(" 12.50 "), 12.5);
  for (const s of ["0", "-1", "1.001", "1e2", "Infinity", "1000000", ""])
    assert.throws(() => offerAmount(s));
});
test("new offers reject invalid IDs and overlong notes before querying", async () => {
  await assert.rejects(makeOffer({}, "1", randomUUID(), "2", ""));
  await assert.rejects(
    makeOffer({}, randomUUID(), randomUUID(), "2", "x".repeat(501)),
  );
});
test("offer history rejects malformed cursors", async () => {
  await assert.rejects(loadOfferEvents({}, randomUUID(), 0));
  await assert.rejects(loadOfferEvents({}, randomUUID(), NaN));
});
test("offer pagination rejects invalid pages", async () => {
  await assert.rejects(loadOffers({}, -1));
  await assert.rejects(loadOffers({}, 1.2));
});
test("changing accounts prevents a response before a write", async () => {
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: randomUUID() } },
        error: null,
      }),
    },
  };
  await assert.rejects(
    respondToOffer(client, { id: randomUUID() }, randomUUID(), "accepted"),
    /session changed/,
  );
});
