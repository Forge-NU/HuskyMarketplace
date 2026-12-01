import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  messageText,
  mergeMessages,
  loadMessages,
  loadInbox,
  startConversation,
  sendMessage,
  reportMessage,
} from "../lib/messages/service.ts";
test("messages trim whitespace and enforce the database character limit", () => {
  assert.equal(messageText("  hello  "), "hello");
  assert.equal(messageText("😀".repeat(1000)).length, 2000);
  assert.throws(() => messageText(" \n "));
  assert.throws(() => messageText("😀".repeat(1001)));
});
test("refresh merges receipts and sorts delayed acknowledgements without dropping history", () => {
  const one = { id: "a", created_at: "2026-12-01T12:00:00Z", is_read: false };
  const two = { id: "b", created_at: "2026-12-01T12:00:01Z", is_read: false };
  assert.deepEqual(mergeMessages([two, one], [{ ...one, is_read: true }]), [
    { ...one, is_read: true },
    two,
  ]);
  assert.deepEqual(mergeMessages([one, two], []), [one, two]);
});
test("equal timestamps have a stable ID order", () => {
  const a = { id: "a", created_at: "2026-12-01T12:00:00Z" };
  const b = { ...a, id: "b" };
  assert.deepEqual(mergeMessages([b], [a]), [a, b]);
});
test("invalid listing IDs never reach Supabase", async () => {
  await assert.rejects(startConversation({}, "123"), /unavailable/);
  await assert.rejects(loadMessages({}, "bad"), /unavailable/);
});
test("pagination rejects query syntax and invalid offsets", async () => {
  await assert.rejects(
    loadMessages({}, randomUUID(), {
      id: randomUUID(),
      created_at: "2026-01-01,content.neq.x",
    }),
    /date/,
  );
  await assert.rejects(loadInbox({}, randomUUID(), -1), /page/);
  await assert.rejects(loadInbox({}, randomUUID(), NaN), /page/);
});
test("account changes stop a send before writing", async () => {
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: randomUUID() } },
        error: null,
      }),
    },
  };
  await assert.rejects(
    sendMessage(client, randomUUID(), randomUUID(), "hello", randomUUID()),
    /session changed/,
  );
});
test("empty reports are rejected before writing", async () => {
  await assert.rejects(
    reportMessage({}, randomUUID(), "  ", randomUUID()),
    /reason/,
  );
});
