import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

export function runLocalSQL(sql) {
  const container =
    process.env.HUSKY_TEST_DB_CONTAINER ?? "supabase_db_software-team-3";
  assert.match(
    container,
    /^supabase_db_[a-zA-Z0-9_-]+$/,
    "Use a disposable local Supabase container",
  );
  const context = process.env.DOCKER_CONTEXT;
  const args = context ? ["--context", context] : [];
  execFileSync(
    "docker",
    [
      ...args,
      "exec",
      "-i",
      container,
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    {
      input: sql,
      stdio: ["pipe", "ignore", "pipe"],
    },
  );
}
