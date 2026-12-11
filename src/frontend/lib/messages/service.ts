import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID, SELECT, type Listing } from "../listings/model.ts";

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  is_read: boolean;
};
export type Thread = {
  id: string;
  listing_id: string | null;
  moving_post_id?: string | null;
  can_message?: boolean;
  moving?: { id: string; title: string; description: string } | null;
  moderation_stopped?: boolean;
  buyer_id: string | null;
  seller_id: string | null;
  last_message: Message | null;
  unread: number;
  activity_at: string;
  buyer_blocked: boolean;
  seller_blocked: boolean;
  contact: string;
  listing: Listing | null;
};
const COLUMNS = "id,conversation_id,sender_id,content,created_at,is_read";
function validId(id: string) {
  if (!UUID.test(id)) throw new Error("This conversation is unavailable.");
}
export function messageText(value: string) {
  const text = value.trim();
  if (!text || [...text].length > 1000)
    throw new Error("Use a message between 1 and 1,000 characters.");
  return text;
}
export async function messageAccount(client: SupabaseClient) {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user)
    throw new Error("Please sign in again to open Messages.");
  return data.user.id;
}
export async function startConversation(
  client: SupabaseClient,
  listingId: string,
) {
  validId(listingId);
  const userId = await messageAccount(client);
  const listing = await client
    .from("listings")
    .select("seller_id")
    .eq("id", listingId)
    .eq("status", "approved")
    .eq("is_available", true)
    .maybeSingle();
  if (listing.error)
    throw new Error("Could not check this listing. Please retry.");
  if (!listing.data) throw new Error("This listing is no longer available.");
  if (listing.data.seller_id === userId)
    throw new Error("This is your listing.");
  const existing = () =>
    client
      .from("conversations")
      .select("id")
      .eq("listing_id", listingId)
      .eq("buyer_id", userId)
      .eq("seller_id", listing.data!.seller_id)
      .maybeSingle();
  const found = await existing();
  if (found.error) throw new Error("Messages could not load. Please retry.");
  if (found.data) return found.data.id as string;
  const id = crypto.randomUUID();
  const created = await client
    .from("conversations")
    .insert({
      id,
      listing_id: listingId,
      buyer_id: userId,
      seller_id: listing.data.seller_id,
    })
    .select("id")
    .single();
  if (created.error?.code === "23505") {
    const duplicate = await existing();
    if (!duplicate.error && duplicate.data) return duplicate.data.id as string;
  }
  if (created.error || !created.data)
    throw new Error("Could not start this conversation. Please retry.");
  return created.data.id as string;
}
export async function loadInbox(
  client: SupabaseClient,
  userId: string,
  offset = 0,
  conversation: string | null = null,
) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
    throw new Error("Invalid inbox page.");
  if (conversation) validId(conversation);
  const result = await client.rpc("message_inbox", {
    p_offset: offset,
    p_conversation: conversation,
  });
  if (result.error) throw new Error("Your inbox could not load. Please retry.");
  const rows = (result.data ?? []) as Thread[];
  if (!rows.length) return rows;
  const ids = [
    ...new Set(
      rows
        .map((t) => (t.buyer_id === userId ? t.seller_id : t.buyer_id))
        .filter((id): id is string => !!id),
    ),
  ];
  const listingIds = [
    ...new Set(
      rows.map((t) => t.listing_id).filter((id): id is string => !!id),
    ),
  ];
  const profiles = ids.length
    ? await client
        .from("profiles")
        .select("user_id,display_name,username")
        .in("user_id", ids)
    : { data: [], error: null };
  const listings = listingIds.length
    ? await client.from("listings").select(SELECT).in("id", listingIds)
    : { data: [], error: null };
  const movingIds = [
    ...new Set(
      rows.map((t) => t.moving_post_id).filter((id): id is string => !!id),
    ),
  ];
  const moving = movingIds.length
    ? await client
        .from("moving_posts")
        .select("id,title,description")
        .in("id", movingIds)
    : { data: [], error: null };
  const stops = await client
    .from("message_suspensions")
    .select("conversation_id")
    .in(
      "conversation_id",
      rows.map((t) => t.id),
    );
  if (profiles.error || listings.error || moving.error || stops.error)
    throw new Error("Conversation details could not load. Please retry.");
  return rows.map((t) => {
    const contactId = t.buyer_id === userId ? t.seller_id : t.buyer_id;
    const profile = profiles.data?.find((p) => p.user_id === contactId);
    return {
      ...t,
      moving: moving.data?.find((p) => p.id === t.moving_post_id) ?? null,
      moderation_stopped:
        stops.data?.some((s) => s.conversation_id === t.id) ?? false,
      last_message: t.last_message?.id ? t.last_message : null,
      contact:
        profile?.display_name ||
        profile?.username ||
        (contactId ? "Campus student" : "Account unavailable"),
      listing: (listings.data?.find((l) => l.id === t.listing_id) ??
        null) as Listing | null,
    };
  });
}
export async function loadMessages(
  client: SupabaseClient,
  id: string,
  before?: Message,
) {
  validId(id);
  if (before) {
    validId(before.id);
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(
        before.created_at,
      ) ||
      !Number.isFinite(Date.parse(before.created_at))
    )
      throw new Error("Invalid message date.");
  }
  let query = client.from("messages").select(COLUMNS).eq("conversation_id", id);
  if (before) {
    query = query.or(
      `created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`,
    );
  }
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(50);
  if (error)
    throw new Error(
      "Messages could not load. Your sent messages are still saved. Please retry.",
    );
  return ((data ?? []) as Message[]).reverse();
}
export async function sendMessage(
  client: SupabaseClient,
  conversationId: string,
  id: string,
  value: string,
  userId: string,
) {
  validId(conversationId);
  validId(id);
  const content = messageText(value);
  if ((await messageAccount(client)) !== userId)
    throw new Error("Your session changed. Reload before sending.");
  const result = await client
    .from("messages")
    .insert({ id, conversation_id: conversationId, sender_id: userId, content })
    .select(COLUMNS)
    .single();
  if (result.error?.code === "23505") {
    const saved = await client
      .from("messages")
      .select(COLUMNS)
      .eq("id", id)
      .maybeSingle();
    if (
      !saved.error &&
      saved.data?.conversation_id === conversationId &&
      saved.data.sender_id === userId &&
      saved.data.content === content
    )
      return saved.data as Message;
  }
  if (result.error?.code === "P0001")
    throw new Error("Please wait a minute before sending more messages.");
  if (result.error || !result.data)
    throw new Error(
      "Could not confirm delivery. Your message is here to retry.",
    );
  return result.data as Message;
}
export async function readMessages(
  client: SupabaseClient,
  id: string,
  userId: string,
  ids: string[],
) {
  validId(id);
  if (!ids.length) return;
  ids.forEach(validId);
  const { error } = await client
    .from("messages")
    .update({ is_read: true })
    .eq("conversation_id", id)
    .neq("sender_id", userId)
    .eq("is_read", false)
    .in("id", ids);
  if (error) throw new Error("Read status could not update. Please retry.");
}

export async function setBlocked(
  client: SupabaseClient,
  thread: Thread,
  userId: string,
  blocked: boolean,
) {
  validId(thread.id);
  if ((await messageAccount(client)) !== userId)
    throw new Error("Your session changed. Please reload.");
  const column =
    userId === thread.buyer_id ? "buyer_blocked" : "seller_blocked";
  const { data, error } = await client
    .from("conversations")
    .update({ [column]: blocked })
    .eq("id", thread.id)
    .select("id")
    .single();
  if (error || !data)
    throw new Error("Could not change messaging preferences. Please retry.");
  return { ...thread, [column]: blocked };
}
export async function reportMessage(
  client: SupabaseClient,
  messageId: string,
  reason: string,
  userId: string,
) {
  validId(messageId);
  if (!reason.trim() || reason.trim().length > 500)
    throw new Error("Add a reason of up to 500 characters.");
  if ((await messageAccount(client)) !== userId)
    throw new Error("Your session changed. Please reload.");
  const { error } = await client.from("message_reports").insert({
    id: crypto.randomUUID(),
    message_id: messageId,
    reporter_id: userId,
    reason: reason.trim(),
  });
  if (error?.code === "23505") return;
  if (error) throw new Error("Your report could not be saved. Please retry.");
}

export function mergeMessages(previous: Message[], incoming: Message[]) {
  return [
    ...new Map([...previous, ...incoming].map((m) => [m.id, m])).values(),
  ].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
}
