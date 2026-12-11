// Shared setup for the Showcase seed scripts (#51).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

export function env(name) {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `Missing ${name}. Copy showcase.env.example to .env.showcase.local and fill it in.`,
    );
  return value;
}

// Refuses to touch a non-local project unless --production is passed.
export function adminClient() {
  const url = env("SHOWCASE_SUPABASE_URL");
  const local = ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  if (!local && !process.argv.includes("--production")) {
    console.error(
      `Refusing to run against ${url}. Add --production if that is intended.`,
    );
    process.exit(1);
  }
  console.log(`Target: ${url} ${local ? "(local)" : "(PRODUCTION)"}`);
  return createClient(url, env("SHOWCASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export const readJson = (file) =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));

// Ids of the demo accounts created from this machine, per Supabase project.
// Gitignored, since it contains the demo emails.
const ID_FILE = new URL("./.showcase-accounts.local.json", import.meta.url);
export const readIdFile = () =>
  existsSync(ID_FILE) ? JSON.parse(readFileSync(ID_FILE, "utf8")) : {};
export const writeIdFile = (data) =>
  writeFileSync(ID_FILE, JSON.stringify(data, null, 2) + "\n");

export const expectedEmail = (account) =>
  `${env("SHOWCASE_EMAIL_LOCAL_PART")}+${account.emailTag}@northeastern.edu`.toLowerCase();

// app_metadata can only be set with the admin key, unlike user_metadata.
export const isDemo = (user) => user?.app_metadata?.showcase === true;

// Sorts the ID file's entries into:
//   verified: the account exists, its username is in accounts.json, its email
//             is the expected demo address, and it has the admin-only marker
//   gone:     the account was already deleted (only its files may be left)
//   rejected: anything else, which is never touched
export async function verifiedDemoAccounts(supabase) {
  const accounts = readJson("./accounts.json");
  const listed = readIdFile()[env("SHOWCASE_SUPABASE_URL")] ?? [];
  const verified = [];
  const gone = [];
  const rejected = [];
  for (const entry of listed) {
    const { data, error } = await supabase.auth.admin.getUserById(entry.id);
    if (error?.status === 404) {
      gone.push(entry);
      continue;
    }
    // Any other error (e.g. network) stops here, so an existing account is
    // never mistaken for a deleted one.
    if (error) throw new Error(`Could not look up ${entry.username}: ${error.message}`);
    const user = data.user;
    const account = accounts.find((a) => a.username === entry.username);
    const reason = !account
      ? "not in accounts.json"
      : user.email?.toLowerCase() !== expectedEmail(account)
        ? "email doesn't match"
        : !isDemo(user)
          ? "missing the admin-only demo marker"
          : null;
    (reason ? rejected : verified).push({
      ...entry,
      email: user.email,
      reason,
    });
  }
  return { verified, gone, rejected };
}
