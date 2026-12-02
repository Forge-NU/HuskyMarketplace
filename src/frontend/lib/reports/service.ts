import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID } from "../listings/model.ts";
async function account(client: SupabaseClient) {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("Please sign in again.");
  return data.user.id;
}
export async function markSold(client: SupabaseClient, id: string) {
  if (!UUID.test(id)) throw new Error("Invalid listing.");
  const uid = await account(client);
  const { data, error } = await client
    .from("listings")
    .update({ status: "sold", is_available: false })
    .eq("id", id)
    .eq("seller_id", uid)
    .eq("status", "approved")
    .eq("is_available", true)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("Could not mark this listing sold. Please retry.");
  if (data) return;
  const existing = await client
    .from("listings")
    .select("id")
    .eq("id", id)
    .eq("seller_id", uid)
    .eq("status", "sold")
    .maybeSingle();
  if (existing.error || !existing.data)
    throw new Error("This listing changed. Refresh before trying again.");
}
export const REPORT_REASONS = [
  "Prohibited item",
  "Misleading listing",
  "Spam or scam",
  "Harassment",
  "Other",
];
export async function reportListing(
  client: SupabaseClient,
  id: string,
  reason: string,
  description: string,
) {
  if (
    !UUID.test(id) ||
    !REPORT_REASONS.includes(reason) ||
    description.length > 1000
  )
    throw new Error("Choose a reason and keep details under 1,000 characters.");
  const uid = await account(client);
  const { error } = await client.from("reports").insert({
    id: crypto.randomUUID(),
    listing_id: id,
    reporter_id: uid,
    reason,
    description: description.trim() || null,
  });
  if (error?.code === "23505") return;
  if (error?.code === "P0001")
    throw new Error("Please wait a few minutes before sending more reports.");
  if (error) throw new Error("Your report could not be saved. Please retry.");
}
export type Report = {
  id: string;
  listing_id: string | null;
  reason: string;
  description: string | null;
  status: string;
  created_at: string;
};
export async function loadReports(
  client: SupabaseClient,
  page = 1,
  moderator = false,
) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    throw new Error("Invalid reports page.");
  const uid = await account(client);
  if (moderator) {
    const access = await client.rpc("is_moderator");
    if (access.error || access.data !== true)
      throw new Error("Moderator access required.");
  }
  let query = client
    .from("reports")
    .select("id,listing_id,reason,description,status,created_at", {
      count: "exact",
    });
  query = moderator
    ? query.eq("status", "open").neq("reporter_id", uid)
    : query.eq("reporter_id", uid);
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * 25, page * 25 - 1);
  if (error || count === null)
    throw new Error("Reports could not load. Please retry.");
  if ((await account(client)) !== uid)
    throw new Error("Your session changed. Reload before viewing reports.");
  return { items: (data ?? []) as Report[], count };
}
export async function resolveReport(
  client: SupabaseClient,
  id: string,
  action: "dismiss" | "remove",
) {
  if (!UUID.test(id)) throw new Error("Invalid report.");
  const { data, error } = await client.rpc("resolve_listing_report", {
    p_id: id,
    p_action: action,
  });
  if (error || data !== true)
    throw new Error(
      "The report changed or another moderator must review it. Refresh before trying again.",
    );
}
