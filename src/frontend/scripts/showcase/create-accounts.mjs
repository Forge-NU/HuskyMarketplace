// Creates the Showcase demo accounts (#51) and records their ids in the
// gitignored ID file, which cleanup.mjs uses to decide what it may delete.
// Run from src/frontend:
//   node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/create-accounts.mjs
import {
  env,
  adminClient,
  readJson,
  readIdFile,
  writeIdFile,
  expectedEmail,
  isDemo,
} from "./showcase-env.mjs";

const supabase = adminClient();
const password = env("SHOWCASE_PASSWORD");
const accounts = readJson("./accounts.json");
const project = env("SHOWCASE_SUPABASE_URL");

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

function record(id, username) {
  const ids = readIdFile();
  const entries = (ids[project] ?? []).filter((e) => e.id !== id);
  ids[project] = [...entries, { id, username }];
  writeIdFile(ids);
}

for (const account of accounts) {
  const email = expectedEmail(account);
  const existing = await findUserByEmail(email);

  if (existing) {
    // The address is one of our own demo addresses. Accounts made by an earlier
    // version only had the user-editable marker, so add the admin-only one.
    if (!isDemo(existing)) {
      const { error } = await supabase.auth.admin.updateUserById(existing.id, {
        app_metadata: { showcase: true },
      });
      if (error)
        throw new Error(`Could not mark ${account.username}: ${error.message}`);
    }
    record(existing.id, account.username);
    console.log(`exists   ${account.username}  ${existing.id}`);
    continue;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { showcase: true }, // only the admin key can set this
    user_metadata: {
      username: account.username,
      display_name: account.displayName,
      bio: account.bio,
      campus_area: account.area,
      campus: account.campus,
      school_year: account.schoolYear,
    },
  });
  if (error)
    throw new Error(`Could not create ${account.username}: ${error.message}`);
  record(data.user.id, account.username);
  console.log(`created  ${account.username}  ${data.user.id}`);
}
