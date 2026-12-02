import test from "node:test";
import assert from "node:assert/strict";
import {
  loadMessageReports,
  resolveMessageReport,
  resumeConversation,
} from "../lib/messages/reports.ts";
test("message review rejects malformed pages before reading private data", async () => {
  for (const page of [0, NaN, 1.5, 100001])
    await assert.rejects(loadMessageReports({}, true, page));
});
test("message moderation rejects malformed targets before writing", async () => {
  await assert.rejects(resolveMessageReport({}, "1", "stop"));
  await assert.rejects(resumeConversation({}, "1"));
});
test("student cannot enter moderator report queue", async () => {
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "student" } } }) },
    rpc: async () => ({ data: false, error: null }),
  };
  await assert.rejects(loadMessageReports(client, true), /Moderator access/);
});
