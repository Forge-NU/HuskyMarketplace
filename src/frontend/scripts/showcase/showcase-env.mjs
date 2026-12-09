// Shared setup for the Showcase seed scripts (#51).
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

// Demo accounts by username, found by the showcase marker in their metadata.
export async function showcaseUsers(supabase) {
  const users = new Map();
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    for (const u of data.users)
      if (u.user_metadata?.showcase) users.set(u.user_metadata.username, u.id);
    if (data.users.length < 200) return users;
  }
}
