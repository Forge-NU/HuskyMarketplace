import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { WORKFLOW_VERSION } from "../lib/listings/model.ts";
import { deleteListing } from "../lib/listings/service.ts";
import {
  markSold,
  reportListing,
  loadReports,
  resolveReport,
} from "../lib/reports/service.ts";
test("sold transitions reject invalid IDs before any write", async () => {
  await assert.rejects(markSold({}, "123"), /Invalid listing/);
});
test("reports require a supported reason and bounded details", async () => {
  await assert.rejects(reportListing({}, randomUUID(), "", ""));
  await assert.rejects(
    reportListing({}, randomUUID(), "Spam or scam", "x".repeat(1001)),
  );
});
test("report pagination rejects invalid requests", async () => {
  await assert.rejects(loadReports({}, 0));
  await assert.rejects(loadReports({}, NaN));
});
test("review requests validate UUIDs before invoking RPCs", async () => {
  await assert.rejects(resolveReport({}, "bad", "remove"));
});
test("ordinary accounts cannot request the moderator queue", async () => {
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: randomUUID() } },
        error: null,
      }),
    },
    rpc: async () => ({ data: false, error: null }),
  };
  await assert.rejects(
    loadReports(client, 1, true),
    /Moderator access required/,
  );
});

test("a session change prevents returning a report page", async () => {
  let calls = 0;
  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    order() {
      return this;
    },
    range: async () => ({ data: [], count: 0, error: null }),
  };
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: ++calls === 1 ? "first" : "second" } },
        error: null,
      }),
    },
    from: () => query,
  };
  await assert.rejects(loadReports(client), /session changed/);
});

test("a report hold shows the review message without starting photo cleanup", async () => {
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: randomUUID() } },
        error: null,
      }),
    },
    rpc: async (name) =>
      name === "listing_workflow_version"
        ? { data: WORKFLOW_VERSION, error: null }
        : { data: null, error: { code: "55000" } },
    storage: {
      from: () => assert.fail("A rejected deletion must not remove photos"),
    },
  };
  await assert.rejects(
    deleteListing(client, randomUUID()),
    /awaiting review and cannot be deleted yet/,
  );
});
