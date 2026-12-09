// Creates the Showcase demo accounts (#51).
// Run from src/frontend:
//   node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/create-accounts.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

function env(name) {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `Missing ${name}. Copy showcase.env.example to .env.showcase.local and fill it in.`,
    );
  return value;
}

const url = env("SHOWCASE_SUPABASE_URL");
const local = ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
if (!local && !process.argv.includes("--production")) {
  console.error(
    `Refusing to run against ${url}. Add --production if that is intended.`,
  );
  process.exit(1);
}

const supabase = createClient(url, env("SHOWCASE_SERVICE_ROLE_KEY"), {
  auth: { autoRefreshToken: false, persistSession: false },
});
const localPart = env("SHOWCASE_EMAIL_LOCAL_PART");
const password = env("SHOWCASE_PASSWORD");
const accounts = JSON.parse(
  readFileSync(new URL("./accounts.json", import.meta.url), "utf8"),
);

async function findUserByEmail(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    const user = data.users.find((u) => u.email?.toLowerCase() === email);
    if (user) return user;
    if (data.users.length < 200) return null;
  }
}

console.log(`Target: ${url} ${local ? "(local)" : "(PRODUCTION)"}`);
for (const account of accounts) {
  const email =
    `${localPart}+${account.emailTag}@northeastern.edu`.toLowerCase();

  const existing = await findUserByEmail(email);
  if (existing) {
    console.log(`exists   ${account.username}  ${existing.id}`);
    continue;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      username: account.username,
      display_name: account.displayName,
      bio: account.bio,
      campus_area: account.area,
      campus: account.campus,
      school_year: account.schoolYear,
      showcase: true,
    },
  });
  if (error)
    throw new Error(`Could not create ${account.username}: ${error.message}`);
  console.log(`created  ${account.username}  ${data.user.id}`);
}
