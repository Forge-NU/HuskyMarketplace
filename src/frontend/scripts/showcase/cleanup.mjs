// Removes everything the Showcase seed created (#51): the demo accounts, which
// also removes their profiles, listings, photo rows, and saves, plus their
// files in Storage. Dry run by default; add --confirm to actually delete.
// Run from src/frontend:
//   node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/cleanup.mjs [--confirm]
import { adminClient, showcaseUsers } from "./showcase-env.mjs";

const confirm = process.argv.includes("--confirm");
const supabase = adminClient();
const users = await showcaseUsers(supabase);

// Every file under a folder, including subfolders (one per listing).
async function filesUnder(bucket, folder) {
  const { data, error } = await supabase.storage
    .from(bucket)
    .list(folder, { limit: 1000 });
  if (error) throw error;
  const files = [];
  for (const item of data) {
    const path = `${folder}/${item.name}`;
    if (item.id) files.push(path);
    else files.push(...(await filesUnder(bucket, path)));
  }
  return files;
}

async function removeFiles(bucket, paths) {
  if (!paths.length) return;
  const { error } = await supabase.storage.from(bucket).remove(paths);
  if (error)
    throw new Error(`Could not remove files from ${bucket}: ${error.message}`);
}

if (!users.size) console.log("No Showcase accounts found. Nothing to clean up.");
for (const [username, id] of users) {
  const photos = await filesUnder("listing-photos", id);
  const avatar = await filesUnder("profile-photos", id);
  console.log(
    `${username}: account, its listings and saves, ${photos.length + avatar.length} files`,
  );
  if (!confirm) continue;

  // Account first: if this fails (e.g. an open report on one of its
  // listings), nothing about the account has changed yet.
  const { error } = await supabase.auth.admin.deleteUser(id);
  if (error) {
    console.error(`  skipped ${username}: ${error.message}`);
    continue;
  }
  await removeFiles("listing-photos", photos);
  await removeFiles("profile-photos", avatar);
  console.log(`  deleted ${username}`);
}
if (!confirm) console.log("Dry run. Add --confirm to delete.");
