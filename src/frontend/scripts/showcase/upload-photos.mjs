// Uploads listing photos for the Showcase seed (#51).
// Run from src/frontend after create-accounts.mjs:
//   node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/upload-photos.mjs
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { env, adminClient, verifiedDemoAccounts } from "./showcase-env.mjs";

const BUCKET = "listing-photos";
const MAX_BYTES = 1024 * 1024;

const supabase = adminClient();
const photosDir = env("SHOWCASE_PHOTOS_DIR");
const listings = JSON.parse(
  readFileSync(new URL("./listings.json", import.meta.url), "utf8"),
);
const { verified } = await verifiedDemoAccounts(supabase);
const users = new Map(verified.map((a) => [a.username, a.id]));

for (const listing of listings) {
  if (!users.has(listing.seller))
    throw new Error(
      `No demo account for ${listing.seller}. Run create-accounts.mjs first.`,
    );
  for (const file of listing.photos) {
    const path = join(photosDir, file);
    if (!existsSync(path)) throw new Error(`Missing photo: ${file}`);
    const bytes = readFileSync(path);
    const isWebp =
      bytes.subarray(0, 4).toString() === "RIFF" &&
      bytes.subarray(8, 12).toString() === "WEBP";
    if (!isWebp) throw new Error(`${file} is not WebP. Convert it first.`);
    if (statSync(path).size > MAX_BYTES)
      throw new Error(`${file} is over 1 MB.`);
  }
}

for (const listing of listings) {
  const sellerId = users.get(listing.seller);
  for (const [index, file] of listing.photos.entries()) {
    const path = `${sellerId}/${listing.id}/photo-${index + 1}.webp`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, readFileSync(join(photosDir, file)), {
        contentType: "image/webp",
        upsert: true,
      });
    if (error)
      throw new Error(
        `Upload failed for ${listing.title} (${file}): ${error.message}`,
      );
  }
  console.log(`uploaded ${listing.photos.length}  ${listing.title}`);
}
