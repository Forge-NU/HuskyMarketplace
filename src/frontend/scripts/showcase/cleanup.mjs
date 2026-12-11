// Removes everything the Showcase seed created (#51): the demo accounts, which
// also removes their profiles, listings, photo rows, and saves, plus their
// files in Storage. Only deletes accounts listed in the ID file that pass every
// check in verifiedDemoAccounts. Dry run by default; add --confirm to delete.
// Run from src/frontend:
//   node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/cleanup.mjs [--confirm]
import {
  env,
  adminClient,
  readIdFile,
  writeIdFile,
  verifiedDemoAccounts,
} from "./showcase-env.mjs";

const confirm = process.argv.includes("--confirm");
const supabase = adminClient();
const project = env("SHOWCASE_SUPABASE_URL");
const { verified, rejected } = await verifiedDemoAccounts(supabase);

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

function forget(id) {
  const ids = readIdFile();
  ids[project] = (ids[project] ?? []).filter((e) => e.id !== id);
  writeIdFile(ids);
}

for (const r of rejected)
  console.log(`not deleting ${r.username} (${r.id}): ${r.reason}`);
if (!verified.length) console.log("No verified demo accounts. Nothing to clean up.");

for (const account of verified) {
  const photos = await filesUnder("listing-photos", account.id);
  const avatar = await filesUnder("profile-photos", account.id);
  console.log(
    `${account.username}  ${account.email}  ${account.id}  ${photos.length + avatar.length} files`,
  );
  if (!confirm) continue;

  // Account first: if this fails (e.g. an open report on one of its
  // listings), nothing about the account has changed yet.
  const { error } = await supabase.auth.admin.deleteUser(account.id);
  if (error) {
    console.error(`  skipped ${account.username}: ${error.message}`);
    continue;
  }
  await removeFiles("listing-photos", photos);
  await removeFiles("profile-photos", avatar);
  forget(account.id);
  console.log(`  deleted ${account.username}`);
}
if (!confirm && verified.length)
  console.log("Dry run. These accounts would be deleted. Add --confirm to delete.");
