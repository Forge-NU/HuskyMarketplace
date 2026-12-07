import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID } from "../listings/model.ts";
export type Offer = {
  id: string;
  listing_id: string | null;
  buyer_id: string | null;
  seller_id: string | null;
  proposed_by: string | null;
  amount: number;
  note: string;
  state: string;
  version: number;
  created_at: string;
  updated_at: string;
  listings: {
    id: string;
    title: string;
    price: number | null;
    status: string;
    is_available: boolean;
  } | null;
  contact?: string;
};
export type OfferEvent = {
  version: number;
  actor_id: string | null;
  state: string;
  amount: number;
  note: string;
  created_at: string;
};
const SELECT =
  "id,listing_id,buyer_id,seller_id,proposed_by,amount,note,state,version,created_at,updated_at,listings(id,title,price,status,is_available)";
export function offerAmount(value: string) {
  const s = value.trim();
  if (
    !/^\d+(\.\d{1,2})?$/.test(s) ||
    !Number.isFinite(+s) ||
    +s <= 0 ||
    +s > 999999.99
  )
    throw new Error(
      "Enter an amount from $0.01 to $999,999.99 with up to two decimal places.",
    );
  return +s;
}
function validId(id: string) {
  if (!UUID.test(id)) throw new Error("This offer is unavailable.");
}
async function account(client: SupabaseClient) {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user)
    throw new Error("Please sign in again to manage offers.");
  return data.user.id;
}
export async function makeOffer(
  client: SupabaseClient,
  id: string,
  listingId: string,
  amount: string,
  note: string,
) {
  validId(id);
  validId(listingId);
  const value = offerAmount(amount);
  if (note.length > 500)
    throw new Error("Keep your note under 500 characters.");
  const uid = await account(client);
  const listing = await client
    .from("listings")
    .select("seller_id,price")
    .eq("id", listingId)
    .eq("status", "approved")
    .eq("is_available", true)
    .maybeSingle();
  if (listing.error)
    throw new Error("Could not check the listing. Please retry.");
  if (!listing.data || !(Number(listing.data.price) > 0))
    throw new Error("This listing is not available for offers.");
  if (listing.data.seller_id === uid)
    throw new Error("You cannot make an offer on your own listing.");
  const { data, error } = await client
    .from("offers")
    .insert({
      id,
      listing_id: listingId,
      buyer_id: uid,
      seller_id: listing.data.seller_id,
      proposed_by: uid,
      amount: value,
      note: note.trim(),
    })
    .select(SELECT)
    .single();
  if (error?.code === "23505") {
    const existing = await client
      .from("offers")
      .select(SELECT)
      .eq("id", id)
      .maybeSingle();
    if (
      !existing.error &&
      existing.data?.buyer_id === uid &&
      existing.data.listing_id === listingId &&
      Number(existing.data.amount) === value &&
      existing.data.note === note.trim()
    )
      return existing.data as unknown as Offer;
    throw new Error(
      "You already have an open offer on this listing. Manage it below.",
    );
  }
  if (error?.code === "P0001")
    throw new Error("Please wait a minute before making more offers.");
  if (error || !data)
    throw new Error(
      "Could not confirm this offer. Your details are here to retry.",
    );
  return data as unknown as Offer;
}
export async function loadOffers(client: SupabaseClient, page = 1) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    throw new Error("Invalid offers page.");
  const uid = await account(client);
  const { data, error, count } = await client
    .from("offers")
    .select(SELECT, { count: "exact" })
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * 25, page * 25 - 1);
  if (error || count === null)
    throw new Error("Offers could not load. Please retry.");
  const rows = (data ?? []) as unknown as Offer[];
  const ids = [
    ...new Set(
      rows
        .map((o) => (o.buyer_id === uid ? o.seller_id : o.buyer_id))
        .filter((id): id is string => !!id),
    ),
  ];
  const profiles = ids.length
    ? await client
        .from("profiles")
        .select("user_id,display_name,username")
        .in("user_id", ids)
    : { data: [], error: null };
  if (profiles.error)
    throw new Error("Offer details could not load. Please retry.");
  if ((await account(client)) !== uid)
    throw new Error("Your session changed. Reload before viewing offers.");
  return {
    userId: uid,
    count,
    items: rows.map((o) => {
      const contactId = o.buyer_id === uid ? o.seller_id : o.buyer_id;
      const p = profiles.data?.find((p) => p.user_id === contactId);
      return {
        ...o,
        contact:
          p?.display_name ||
          p?.username ||
          (contactId ? "Campus student" : "Account unavailable"),
      };
    }),
  };
}
export async function respondToOffer(
  client: SupabaseClient,
  offer: Offer,
  userId: string,
  action: "accepted" | "declined" | "withdrawn" | "countered",
  amount = "",
  note = "",
) {
  validId(offer.id);
  if ((await account(client)) !== userId)
    throw new Error("Your session changed. Reload before responding.");
  const fields: Record<string, unknown> = { state: action };
  if (action === "countered") {
    fields.amount = offerAmount(amount);
    if (note.length > 500)
      throw new Error("Keep your note under 500 characters.");
    fields.note = note.trim();
    fields.proposed_by = userId;
  }
  const { data, error } = await client
    .from("offers")
    .update(fields)
    .eq("id", offer.id)
    .eq("version", offer.version)
    .select(SELECT)
    .maybeSingle();
  if (error?.code === "23505")
    throw new Error("Another offer is already accepted for this item.");
  if (error?.code === "P0001")
    throw new Error("Please wait a minute before responding again.");
  if (error || !data)
    throw new Error(
      "This offer changed or is no longer available. Refresh before responding.",
    );
  return data as unknown as Offer;
}
export async function loadOfferEvents(
  client: SupabaseClient,
  id: string,
  before?: number,
) {
  validId(id);
  if (before !== undefined && (!Number.isSafeInteger(before) || before < 1))
    throw new Error("Invalid history page.");
  let query = client
    .from("offer_events")
    .select("version,actor_id,state,amount,note,created_at")
    .eq("offer_id", id);
  if (before) query = query.lt("version", before);
  const { data, error } = await query
    .order("version", { ascending: false })
    .limit(50);
  if (error) throw new Error("Offer history could not load. Please retry.");
  return (data ?? []) as OfferEvent[];
}
export async function offerConversation(
  client: SupabaseClient,
  offer: Offer,
  userId: string,
) {
  if ((await account(client)) !== userId)
    throw new Error("Your session changed. Reload before opening Messages.");
  if (!offer.listing_id || !offer.buyer_id || !offer.seller_id)
    throw new Error("The listing or account is unavailable.");
  const existing = () =>
    client
      .from("conversations")
      .select("id")
      .eq("listing_id", offer.listing_id)
      .eq("buyer_id", offer.buyer_id)
      .eq("seller_id", offer.seller_id)
      .maybeSingle();
  const found = await existing();
  if (found.error)
    throw new Error("Messages could not open. Your offer is still saved.");
  if (found.data) return found.data.id as string;
  const created = await client
    .from("conversations")
    .insert({
      id: crypto.randomUUID(),
      listing_id: offer.listing_id,
      buyer_id: offer.buyer_id,
      seller_id: offer.seller_id,
    })
    .select("id")
    .single();
  if (created.error?.code === "23505") {
    const retry = await existing();
    if (!retry.error && retry.data) return retry.data.id as string;
  }
  if (created.error || !created.data)
    throw new Error("Messages could not open. Your offer is still saved.");
  return created.data.id as string;
}
