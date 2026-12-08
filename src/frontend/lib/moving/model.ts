export const MOVING_CATEGORIES = [
  "Carrying & loading",
  "Pickup & delivery",
  "Furniture assembly",
  "Packing & organizing",
];
export const MOVING_AREAS = [
  "Fenway",
  "West Village",
  "East Village",
  "LightView",
  "Ruggles",
  "Other near campus",
];
export type MovingForm = {
  kind: string;
  title: string;
  description: string;
  category: string;
  area: string;
  rate: string;
  rate_type: string;
  scheduled_date: string;
  availability: string;
};
export const EMPTY_MOVING: MovingForm = {
  kind: "request",
  title: "",
  description: "",
  category: "",
  area: "",
  rate: "",
  rate_type: "total",
  scheduled_date: "",
  availability: "",
};
export type MovingPost = {
  id: string;
  owner_id: string;
  kind: string;
  title: string;
  description: string;
  category: string;
  area: string;
  rate: number;
  rate_type: string;
  scheduled_date: string | null;
  availability: string;
  moderation_state: string;
  review_reason: string;
  job_state: string;
  version: number;
  created_at: string;
  updated_at: string;
  owner_name?: string;
};
export type MovingInterest = {
  id: string;
  post_id: string;
  user_id: string;
  note: string;
  state: string;
  created_at: string;
  updated_at: string;
  name?: string;
};
export type MovingAssignment = {
  post_id: string;
  owner_id: string;
  user_id: string | null;
  name?: string;
};
export type MovingReport = {
  id: string;
  post_id: string;
  reason: string;
  state: string;
  created_at: string;
  moving_posts: { title: string } | null;
};
export const MOVING_SELECT =
  "id,owner_id,kind,title,description,category,area,rate,rate_type,scheduled_date,availability,moderation_state,review_reason,job_state,version,created_at,updated_at";
export function movingFields(form: MovingForm) {
  const title = form.title.trim(),
    description = form.description.trim(),
    availability = form.availability.trim();
  if (
    !["offer", "request"].includes(form.kind) ||
    !MOVING_CATEGORIES.includes(form.category) ||
    !MOVING_AREAS.includes(form.area)
  )
    throw new Error("Choose a post type, service and general campus area.");
  if (
    title.length < 3 ||
    title.length > 100 ||
    !description ||
    description.length > 1000 ||
    availability.length > 100
  )
    throw new Error(
      "Use a title of 3–100 characters, details up to 1,000 and availability up to 100.",
    );
  if (!["hour", "total", "free"].includes(form.rate_type))
    throw new Error("Choose an hourly, total or free rate.");
  const rate = form.rate_type === "free" ? 0 : Number(form.rate);
  if (
    form.rate_type !== "free" &&
    (!/^\d+(\.\d{1,2})?$/.test(form.rate.trim()) ||
      !Number.isFinite(rate) ||
      rate <= 0 ||
      rate > 999999.99)
  )
    throw new Error(
      "Enter a positive amount with up to two decimals, or choose Free.",
    );
  if (
    form.scheduled_date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(form.scheduled_date) ||
      !Number.isFinite(Date.parse(form.scheduled_date + "T12:00:00Z")) ||
      new Date(form.scheduled_date + "T12:00:00Z")
        .toISOString()
        .slice(0, 10) !== form.scheduled_date)
  )
    throw new Error("Choose a valid date.");
  return {
    ...form,
    title,
    description,
    availability,
    rate,
    scheduled_date: form.scheduled_date || null,
  };
}
export function movingRate(post: Pick<MovingPost, "rate" | "rate_type">) {
  return post.rate_type === "free"
    ? "Free"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(Number(post.rate)) +
        (post.rate_type === "hour" ? " / hour" : " total");
}
