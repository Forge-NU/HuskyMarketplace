import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID } from "../listings/model.ts";
import { messageAccount } from "./service.ts";
export type MessageReport = {
  id: string;
  message_id: string;
  reporter_id: string;
  reported_sender: string | null;
  reason: string;
  status: string;
  reported_content: string;
  conversation_id: string;
  created_at: string;
  reviewed_at: string | null;
};
export type MessageStop = { conversation_id: string; created_at: string };
export async function loadMessageReports(
  client: SupabaseClient,
  review: boolean,
  page = 1,
  stopped = false,
) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    throw new Error("Invalid report page.");
  const uid = await messageAccount(client);
  const role = await client.rpc("is_moderator");
  const moderator = !role.error && role.data === true;
  if (review && !moderator) throw new Error("Moderator access required.");
  let reports: MessageReport[] = [],
    stops: MessageStop[] = [],
    count = 0;
  if (review && stopped) {
    const result = await client
      .from("message_suspensions")
      .select("conversation_id,created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("conversation_id", { ascending: false })
      .range((page - 1) * 25, page * 25 - 1);
    if (result.error || result.count === null)
      throw new Error("Stopped conversations could not load. Please retry.");
    stops = result.data;
    count = result.count;
  } else {
    let query = client
      .from("message_reports")
      .select(
        "id,message_id,reporter_id,reported_sender,reason,status,reported_content,conversation_id,created_at,reviewed_at",
        { count: "exact" },
      );
    query = review ? query.eq("status", "open") : query.eq("reporter_id", uid);
    const result = await query
      .order("created_at", { ascending: review })
      .order("id", { ascending: review })
      .range((page - 1) * 25, page * 25 - 1);
    if (result.error || result.count === null)
      throw new Error("Message reports could not load. Please retry.");
    reports = result.data;
    count = result.count;
  }
  if ((await messageAccount(client)) !== uid)
    throw new Error("Your session changed. Reload before viewing reports.");
  return { reports, stops, count, moderator, userId: uid };
}
export async function resolveMessageReport(
  client: SupabaseClient,
  id: string,
  action: "dismiss" | "stop",
) {
  if (!UUID.test(id)) throw new Error("This report is unavailable.");
  const { data, error } = await client.rpc("resolve_message_report", {
    p_id: id,
    p_action: action,
  });
  if (error || data !== true)
    throw new Error(
      "The report changed or another moderator must review it. Refresh before trying again.",
    );
}
export async function resumeConversation(client: SupabaseClient, id: string) {
  if (!UUID.test(id)) throw new Error("This conversation is unavailable.");
  const { data, error } = await client
    .from("message_suspensions")
    .delete()
    .eq("conversation_id", id)
    .select("conversation_id");
  if (error || !data?.length)
    throw new Error(
      "The conversation changed or another moderator must review it. Please refresh.",
    );
}
