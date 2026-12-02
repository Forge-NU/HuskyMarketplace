import test from "node:test";
import assert from "node:assert/strict";
import {
  loadSeller,
  loadSellerListings,
  loadMoverStatus,
} from "../lib/profile/public.ts";
const id = "aaaaaaaa-1111-4111-8111-111111111111";
test("invalid seller IDs return missing without querying", async () =>
  assert.equal(await loadSeller({}, "1"), null));
test("invalid seller pagination never queries", async () => {
  await assert.rejects(loadSellerListings({}, id, 0));
  await assert.rejects(loadSellerListings({}, id, NaN));
});
test("public seller reads select no private fields", async () => {
  let selected;
  const client = {
    from: () => ({
      select(value) {
        selected = value;
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({
        data: { user_id: id, username: "student" },
        error: null,
      }),
    }),
  };
  assert.equal((await loadSeller(client, id)).username, "student");
  assert.equal(selected, "user_id,username,display_name,bio,campus_area");
});
test("profile failures do not become missing profiles", async () => {
  const client = {
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data: null, error: { message: "failed" } }),
    }),
  };
  await assert.rejects(loadSeller(client, id), /could not load/);
});

test("moving status is derived from an approved open offer, not a profile flag", async () => {
  const filters = [];
  const query = {
    select(v) {
      assert.equal(v, "id");
      return this;
    },
    eq(k, v) {
      filters.push([k, v]);
      return this;
    },
    limit: async () => ({ data: [{ id }], error: null }),
  };
  assert.equal(
    await loadMoverStatus(
      {
        from: (name) => {
          assert.equal(name, "moving_posts");
          return query;
        },
      },
      id,
    ),
    true,
  );
  assert.deepEqual(filters, [
    ["owner_id", id],
    ["kind", "offer"],
    ["moderation_state", "approved"],
    ["job_state", "open"],
  ]);
});
test("moving status failures remain errors instead of claiming no services", async () => {
  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    limit: async () => ({ data: null, error: { message: "failed" } }),
  };
  await assert.rejects(
    loadMoverStatus({ from: () => query }, id),
    /could not load/,
  );
});
test("moving status rejects malformed student IDs", async () => {
  await assert.rejects(loadMoverStatus({}, "1"));
});
