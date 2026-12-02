import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID } from "../listings/model.ts";
import {
  MOVING_SELECT,
  MOVING_AREAS,
  MOVING_CATEGORIES,
  movingFields,
  type MovingPost,
  type MovingForm,
  type MovingInterest,
  type MovingAssignment,
  type MovingReport,
} from "./model.ts";
export const MOVING_PAGE_SIZE = 24;
function valid(id: string) {
  if (!UUID.test(id)) throw new Error("This moving post is unavailable.");
}
export async function movingAccount(client: SupabaseClient) {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user)
    throw new Error("Please sign in again to use moving help.");
  return data.user.id;
}
async function names(client: SupabaseClient, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map<string, string>();
  const { data, error } = await client
    .from("profiles")
    .select("user_id,display_name,username")
    .in("user_id", unique);
  if (error) throw new Error("Student details could not load. Please retry.");
  return new Map(
    (data ?? []).map((p) => [
      p.user_id,
      p.display_name || p.username || "Campus student",
    ]),
  );
}
export async function loadMovingPost(client: SupabaseClient, id: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await client
    .from("moving_posts")
    .select(MOVING_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Moving post could not load. Please retry.");
  if (!data) return null;
  const n = await names(client, [data.owner_id]);
  return {
    ...data,
    owner_name: n.get(data.owner_id) || "Campus student",
  } as MovingPost;
}
export type MovingFilter = {
  tab: string;
  q: string;
  area: string;
  category: string;
  page: number;
  owner?: string;
};
export type MovingRow = {
  post: MovingPost | null;
  interest?: MovingInterest;
  report?: MovingReport;
};
export async function loadMovingFeed(
  client: SupabaseClient,
  filters: MovingFilter,
) {
  if (
    !Number.isSafeInteger(filters.page) ||
    filters.page < 1 ||
    filters.page > 100000 ||
    !["offer", "request", "mine", "interests", "reports"].includes(
      filters.tab,
    ) ||
    (filters.area && !MOVING_AREAS.includes(filters.area)) ||
    (filters.category && !MOVING_CATEGORIES.includes(filters.category)) ||
    filters.q.length > 100 ||
    (filters.owner && !UUID.test(filters.owner))
  )
    throw new Error("Invalid moving filters.");
  const uid = await movingAccount(client),
    start = (filters.page - 1) * MOVING_PAGE_SIZE;
  let items: MovingRow[], count: number;
  if (filters.tab === "reports") {
    const response = await client
      .from("moving_reports")
      .select(
        `id,post_id,reason,state,created_at,moving_posts(${MOVING_SELECT})`,
        { count: "exact" },
      )
      .eq("reporter_id", uid)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + MOVING_PAGE_SIZE - 1);
    if (response.error || response.count === null)
      throw new Error("Your reports could not load. Please retry.");
    items = (response.data ?? []).map((row) => ({
      report: row as unknown as MovingReport,
      post: row.moving_posts as unknown as MovingPost | null,
    }));
    count = response.count;
  } else if (filters.tab === "interests") {
    const response = await client
      .from("moving_interests")
      .select(
        `id,post_id,user_id,note,state,created_at,updated_at,moving_posts(${MOVING_SELECT})`,
        { count: "exact" },
      )
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + MOVING_PAGE_SIZE - 1);
    if (response.error || response.count === null)
      throw new Error("Your moving interest could not load. Please retry.");
    items = (response.data ?? []).map((row) => ({
      interest: row as unknown as MovingInterest,
      post: row.moving_posts as unknown as MovingPost | null,
    }));
    count = response.count;
  } else {
    let query = client
      .from("moving_posts")
      .select(MOVING_SELECT, { count: "exact" });
    if (filters.tab === "mine") query = query.eq("owner_id", uid);
    else
      query = query
        .eq("kind", filters.tab)
        .eq("moderation_state", "approved")
        .eq("job_state", "open");
    if (filters.owner) query = query.eq("owner_id", filters.owner);
    if (filters.area) query = query.eq("area", filters.area);
    if (filters.category) query = query.eq("category", filters.category);
    if (filters.q.trim())
      query = query.textSearch("search_vector", filters.q.trim(), {
        config: "english",
        type: "websearch",
      });
    const response = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + MOVING_PAGE_SIZE - 1);
    if (response.error || response.count === null)
      throw new Error("Moving posts could not load. Please retry.");
    items = ((response.data ?? []) as MovingPost[]).map((post) => ({ post }));
    count = response.count;
  }
  const n = await names(client, [
    filters.owner ?? null,
    ...items.map((row) => row.post?.owner_id ?? null),
  ]);
  if ((await movingAccount(client)) !== uid)
    throw new Error("Your session changed. Reload before viewing moving help.");
  return {
    userId: uid,
    ownerName: filters.owner ? n.get(filters.owner) : undefined,
    count,
    items: items.map((row) => ({
      ...row,
      post: row.post
        ? {
            ...row.post,
            owner_name: n.get(row.post.owner_id) || "Campus student",
          }
        : null,
    })),
  };
}
export async function saveMovingDraft(
  client: SupabaseClient,
  id: string,
  form: MovingForm,
  previous?: MovingPost,
) {
  valid(id);
  const fields = movingFields(form),
    uid = await movingAccount(client);
  const response = previous
    ? await client
        .from("moving_posts")
        .update(fields)
        .eq("id", id)
        .eq("owner_id", uid)
        .eq("version", previous.version)
        .eq("moderation_state", "draft")
        .select(MOVING_SELECT)
        .maybeSingle()
    : await client
        .from("moving_posts")
        .insert({ id, owner_id: uid, ...fields })
        .select(MOVING_SELECT)
        .single();
  if (response.error?.code === "23505") {
    const existing = await loadMovingPost(client, id);
    if (
      existing?.owner_id === uid &&
      existing.moderation_state === "draft" &&
      Object.entries(fields).every(
        ([key, value]) => existing[key as keyof MovingPost] === value,
      )
    )
      return existing;
  }
  if (response.error?.code === "P0001")
    throw new Error("Please wait a minute before creating more moving posts.");
  if (response.error || !response.data)
    throw new Error(
      "Your draft could not be saved or changed on another device. Refresh before retrying.",
    );
  return response.data as MovingPost;
}
export async function changeMovingPost(
  client: SupabaseClient,
  post: MovingPost,
  fields: {
    moderation_state?: "pending" | "draft";
    job_state?: "completed" | "cancelled";
  },
) {
  const uid = await movingAccount(client);
  if (uid !== post.owner_id)
    throw new Error("Only the owner can change this post.");
  const { data, error } = await client
    .from("moving_posts")
    .update(fields)
    .eq("id", post.id)
    .eq("owner_id", uid)
    .eq("version", post.version)
    .select(MOVING_SELECT)
    .maybeSingle();
  if (error || !data)
    throw new Error(
      "The post changed or this action is unavailable. Refresh before trying again.",
    );
  return data as MovingPost;
}
export async function loadMovingDetail(
  client: SupabaseClient,
  id: string,
  interestPage = 1,
) {
  if (
    !Number.isSafeInteger(interestPage) ||
    interestPage < 1 ||
    interestPage > 100000
  )
    throw new Error("Invalid interest page.");
  const uid = await movingAccount(client),
    post = await loadMovingPost(client, id);
  if (!post)
    return {
      userId: uid,
      post: null,
      interests: [] as MovingInterest[],
      assignment: null as MovingAssignment | null,
      count: 0,
    };
  const [interest, assignment] = await Promise.all([
    client
      .from("moving_interests")
      .select("id,post_id,user_id,note,state,created_at,updated_at", {
        count: "exact",
      })
      .eq("post_id", id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range((interestPage - 1) * 25, interestPage * 25 - 1),
    client
      .from("moving_assignments")
      .select("post_id,owner_id,user_id")
      .eq("post_id", id)
      .maybeSingle(),
  ]);
  if (interest.error || assignment.error || interest.count === null)
    throw new Error("Moving interest could not load. Please retry.");
  const n = await names(client, [
    ...(interest.data ?? []).map((i) => i.user_id),
    assignment.data?.user_id ?? null,
  ]);
  if ((await movingAccount(client)) !== uid)
    throw new Error("Your session changed. Reload before viewing interest.");
  return {
    userId: uid,
    post,
    interests: (interest.data ?? []).map((i) => ({
      ...i,
      name: n.get(i.user_id) || "Campus student",
    })) as MovingInterest[],
    assignment: assignment.data
      ? ({
          ...assignment.data,
          name: assignment.data.user_id
            ? n.get(assignment.data.user_id) || "Campus student"
            : "Account unavailable",
        } as MovingAssignment)
      : null,
    count: interest.count,
  };
}
export async function expressMovingInterest(
  client: SupabaseClient,
  postId: string,
  id: string,
  note: string,
) {
  valid(postId);
  valid(id);
  if (note.length > 500)
    throw new Error("Keep your note under 500 characters.");
  const uid = await movingAccount(client);
  const { data, error } = await client
    .from("moving_interests")
    .insert({ id, post_id: postId, user_id: uid, note: note.trim() })
    .select("id,post_id,user_id,note,state,created_at,updated_at")
    .single();
  if (error?.code === "23505") {
    const previous = await client
      .from("moving_interests")
      .select("id,post_id,user_id,note,state,created_at,updated_at")
      .eq("post_id", postId)
      .eq("user_id", uid)
      .maybeSingle();
    if (
      !previous.error &&
      previous.data?.state === "interested" &&
      previous.data.note === note.trim()
    )
      return previous.data as MovingInterest;
    throw new Error(
      "You have already responded to this post. Check your interest below.",
    );
  }
  if (error?.code === "P0001")
    throw new Error(
      "Please wait a minute before sending more interest requests.",
    );
  if (error || !data)
    throw new Error(
      "Your interest could not be saved. Check that the post is still open, then retry.",
    );
  return data as MovingInterest;
}
export async function updateMovingInterest(
  client: SupabaseClient,
  interest: MovingInterest,
  state: "interested" | "withdrawn" | "declined",
) {
  const { data, error } = await client
    .from("moving_interests")
    .update({ state })
    .eq("id", interest.id)
    .eq("updated_at", interest.updated_at)
    .select("id")
    .maybeSingle();
  if (error?.code === "P0001")
    throw new Error("Wait briefly before expressing interest again.");
  if (error || !data)
    throw new Error("This interest changed. Refresh and try again.");
}
export async function chooseMovingStudent(
  client: SupabaseClient,
  post: MovingPost,
  studentId: string,
) {
  valid(studentId);
  const uid = await movingAccount(client);
  if (uid !== post.owner_id)
    throw new Error("Only the owner can choose a student.");
  const { error } = await client
    .from("moving_assignments")
    .insert({ post_id: post.id, owner_id: uid, user_id: studentId });
  if (error?.code === "23505") {
    const selected = await client
      .from("moving_assignments")
      .select("user_id")
      .eq("post_id", post.id)
      .maybeSingle();
    if (!selected.error && selected.data?.user_id === studentId) return;
  }
  if (error)
    throw new Error(
      "The post or interest changed. Refresh before choosing someone.",
    );
}
export async function releaseMovingStudent(
  client: SupabaseClient,
  postId: string,
) {
  valid(postId);
  const { data, error } = await client
    .from("moving_assignments")
    .delete()
    .eq("post_id", postId)
    .select("post_id");
  if (error || !data?.length)
    throw new Error(
      "The assignment changed or could not be released. Refresh and try again.",
    );
}
export async function movingConversation(
  client: SupabaseClient,
  post: MovingPost,
  studentId: string,
) {
  valid(studentId);
  const uid = await movingAccount(client);
  if (![post.owner_id, studentId].includes(uid) || studentId === post.owner_id)
    throw new Error("This conversation is unavailable.");
  const existing = () =>
    client
      .from("conversations")
      .select("id")
      .eq("moving_post_id", post.id)
      .eq("buyer_id", studentId)
      .eq("seller_id", post.owner_id)
      .maybeSingle();
  const found = await existing();
  if (found.error) throw new Error("Messages could not open. Please retry.");
  if (found.data) return found.data.id as string;
  const created = await client
    .from("conversations")
    .insert({
      id: crypto.randomUUID(),
      moving_post_id: post.id,
      buyer_id: studentId,
      seller_id: post.owner_id,
    })
    .select("id")
    .single();
  if (created.error?.code === "23505") {
    const retry = await existing();
    if (!retry.error && retry.data) return retry.data.id as string;
  }
  if (created.error || !created.data)
    throw new Error(
      "Messages are unavailable for this interest or task status.",
    );
  return created.data.id as string;
}
export async function reportMovingPost(
  client: SupabaseClient,
  postId: string,
  reason: string,
) {
  valid(postId);
  if (!reason.trim() || reason.length > 500)
    throw new Error("Add a report reason of up to 500 characters.");
  const uid = await movingAccount(client);
  const { error } = await client.from("moving_reports").insert({
    id: crypto.randomUUID(),
    post_id: postId,
    reporter_id: uid,
    reason: reason.trim(),
  });
  if (error?.code === "23505") return;
  if (error?.code === "P0001")
    throw new Error("Please wait before submitting more reports.");
  if (error) throw new Error("Your report could not be saved. Please retry.");
}
export async function loadMovingReview(
  client: SupabaseClient,
  page = 1,
  reports = false,
) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    throw new Error("Invalid review page.");
  const role = await client.rpc("is_moderator");
  if (role.error || role.data !== true)
    throw new Error("Moderator access required.");
  if (reports) {
    const result = await client
      .from("moving_reports")
      .select("id,post_id,reason,state,created_at,moving_posts(title)", {
        count: "exact",
      })
      .eq("state", "open")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range((page - 1) * 25, page * 25 - 1);
    if (result.error || result.count === null)
      throw new Error("Moving reports could not load. Please retry.");
    return {
      posts: [] as MovingPost[],
      reports: result.data as unknown as MovingReport[],
      count: result.count,
    };
  }
  const result = await client
    .from("moving_posts")
    .select(MOVING_SELECT, { count: "exact" })
    .eq("moderation_state", "pending")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range((page - 1) * 25, page * 25 - 1);
  if (result.error || result.count === null)
    throw new Error("Moving review queue could not load. Please retry.");
  return {
    posts: result.data as MovingPost[],
    reports: [] as MovingReport[],
    count: result.count,
  };
}
export async function reviewMovingPost(
  client: SupabaseClient,
  post: MovingPost,
  decision: "approved" | "blocked",
  reason = "",
) {
  if (reason.length > 300 || (decision === "blocked" && !reason.trim()))
    throw new Error("Give a blocking reason of up to 300 characters.");
  const { data, error } = await client.rpc("review_moving_post", {
    p_id: post.id,
    p_version: post.version,
    p_decision: decision,
    p_reason: reason.trim(),
  });
  if (error || data !== true)
    throw new Error(
      "The post changed or review was denied. Refresh before trying again.",
    );
}
export async function resolveMovingReport(
  client: SupabaseClient,
  id: string,
  action: "dismiss" | "remove",
) {
  valid(id);
  const { data, error } = await client.rpc("resolve_moving_report", {
    p_id: id,
    p_action: action,
  });
  if (error || data !== true)
    throw new Error(
      "The report changed or could not be resolved. Please refresh.",
    );
}
