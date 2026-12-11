import test from "node:test";
import assert from "node:assert/strict";
import {
  nextPhotoOrder,
  withdrawListing,
  removeDraftPhoto,
} from "../lib/listings/service.ts";
test("photo slots reuse gaps without colliding with saved uploads", () => {
  assert.equal(nextPhotoOrder([0, 4]), 1);
  assert.equal(nextPhotoOrder([1, 4]), 0);
  assert.equal(nextPhotoOrder([0, 1, 2, 4]), 3);
  assert.throws(() => nextPhotoOrder([0, 1, 2, 3, 4]));
});
test("photo operations reject malformed IDs before requesting data", async () => {
  await assert.rejects(withdrawListing({}, "1"));
  await assert.rejects(removeDraftPhoto({}, "1", "2"));
});
