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
const { verified, gone, rejected } = await verifiedDemoAccounts(supabase);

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

async function accountFiles(id) {
  return {
    "listing-photos": await filesUnder("listing-photos", id),
    "profile-photos": await filesUnder("profile-photos", id),
  };
}

const count = (files) => Object.values(files).flat().length;

// Removes the files and reports any that couldn't be deleted, without stopping.
// Returns true if everything was removed.
async function removeFiles(files) {
  let ok = true;
  for (const [bucket, paths] of Object.entries(files)) {
    if (!paths.length) continue;
    const { error } = await supabase.storage.from(bucket).remove(paths);
    if (error) {
      ok = false;
      console.error(`  could not delete from ${bucket}: ${error.message}`);
      for (const path of paths) console.error(`    ${path}`);
    }
  }
  return ok;
}

// The id stays in the ID file until its account and files are both gone, so a
// re-run can finish removing leftover files.
function forget(id) {
  const ids = readIdFile();
  ids[project] = (ids[project] ?? []).filter((e) => e.id !== id);
  writeIdFile(ids);
}

for (const r of rejected)
  console.log(`not deleting ${r.username} (${r.id}): ${r.reason}`);
if (!verified.length && !gone.length)
  console.log("No verified demo accounts. Nothing to clean up.");

for (const account of verified) {
  const files = await accountFiles(account.id);
  console.log(
    `${account.username}  ${account.email}  ${account.id}  ${count(files)} files`,
  );
  if (!confirm) continue;

  // Account first: if this fails (e.g. an open report on one of its
  // listings), nothing about the account has changed yet.
  const { error } = await supabase.auth.admin.deleteUser(account.id);
  if (error) {
    console.error(`  skipped ${account.username}: ${error.message}`);
    continue;
  }
  if (await removeFiles(files)) {
    forget(account.id);
    console.log(`  deleted ${account.username}`);
  } else {
    console.log(
      `  deleted ${account.username}, but some files remain. Run cleanup again to remove them.`,
    );
  }
}

// Accounts deleted earlier whose files couldn't all be removed.
for (const entry of gone) {
  const files = await accountFiles(entry.id);
  console.log(
    `${entry.username}  ${entry.id}: account already deleted, ${count(files)} leftover files`,
  );
  if (!confirm) continue;
  if (await removeFiles(files)) {
    forget(entry.id);
    console.log(`  removed leftover files for ${entry.username}`);
  }
}

if (!confirm && (verified.length || gone.length))
  console.log("Dry run. Add --confirm to delete the above.");
