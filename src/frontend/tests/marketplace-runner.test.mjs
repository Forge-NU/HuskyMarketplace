import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(
  new URL("../../../scripts/test-marketplace.mjs", import.meta.url),
);
for (const [label, api, mail] of [
  ["hosted Supabase", "https://example.supabase.co", "http://127.0.0.1:54324"],
  ["hosted email", "http://127.0.0.1:54321", "https://example.com"],
]) {
  test(`walkthrough runner rejects ${label} before building or starting services`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "husky-runner-"));
    try {
      const file = join(directory, "status.json");
      await writeFile(
        file,
        JSON.stringify({
          API_URL: api,
          MAILPIT_URL: mail,
          ANON_KEY: "local-fixture",
        }),
      );
      const result = spawnSync(process.execPath, [runner, file], {
        encoding: "utf8",
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Tests require local HTTP origins/);
      assert.doesNotMatch(result.stdout, /Running|next build/);
    } finally {
      await rm(directory, { recursive: true });
    }
  });
}
