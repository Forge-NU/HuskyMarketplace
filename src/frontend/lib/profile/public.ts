import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID, SELECT, type Listing } from "../listings/model.ts";
export type Seller = {
  user_id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  campus_area: string | null;
};
export const SELLER_PAGE_SIZE = 24;
export async function loadSeller(client: SupabaseClient, id: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await client
    .from("profiles")
    .select("user_id,username,display_name,bio,campus_area")
    .eq("user_id", id)
    .maybeSingle();
  if (error)
    throw new Error("This seller's profile could not load. Please retry.");
  return data as Seller | null;
}
export async function loadSellerListings(
  client: SupabaseClient,
  id: string,
  page = 1,
) {
  if (
    !UUID.test(id) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 100000
  )
    throw new Error("Invalid seller page.");
  const start = (page - 1) * SELLER_PAGE_SIZE;
  const { data, error, count } = await client
    .from("listings")
    .select(SELECT, { count: "exact" })
    .eq("seller_id", id)
    .eq("status", "approved")
    .eq("is_available", true)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + SELLER_PAGE_SIZE - 1);
  if (error || count === null)
    throw new Error("This seller's listings could not load. Please retry.");
  return { items: (data ?? []) as unknown as Listing[], count };
}

export async function loadMoverStatus(client: SupabaseClient, id: string) {
  if (!UUID.test(id)) throw new Error("This student is unavailable.");
  const { data, error } = await client
    .from("moving_posts")
    .select("id")
    .eq("owner_id", id)
    .eq("kind", "offer")
    .eq("moderation_state", "approved")
    .eq("job_state", "open")
    .limit(1);
  if (error || !data)
    throw new Error("Moving help status could not load. Please retry.");
  return data.length > 0;
}
