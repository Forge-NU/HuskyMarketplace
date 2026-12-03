"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import {
  EMPTY_MOVING,
  MOVING_AREAS,
  MOVING_CATEGORIES,
  type MovingForm,
  type MovingPost,
} from "@/lib/moving/model";
import {
  loadMovingPost,
  movingAccount,
  saveMovingDraft,
  changeMovingPost,
} from "@/lib/moving/service";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function MovingEditor({
  id,
  kind,
}: {
  id: string | null;
  kind: string;
}) {
  const router = useRouter(),
    stable = useRef(""),
    lock = useRef(false);
  const [form, setForm] = useState<MovingForm>({ ...EMPTY_MOVING, kind }),
    [previous, setPrevious] = useState<MovingPost>(),
    [loading, setLoading] = useState(!!id),
    [allowed, setAllowed] = useState(!id),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!id) return;
    let active = true;
    Promise.all([
      loadMovingPost(createClient(), id),
      movingAccount(createClient()),
    ])
      .then(([p, uid]) => {
        if (!active) return;
        if (
          !p ||
          p.owner_id !== uid ||
          p.moderation_state !== "draft" ||
          p.job_state !== "open"
        )
          throw new Error(
            "Only your open drafts can be edited. Withdraw a submitted post before editing.",
          );
        setPrevious(p);
        setForm({
          ...p,
          rate: String(p.rate),
          scheduled_date: p.scheduled_date ?? "",
        });
        setAllowed(true);
        setError("");
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, retry]);
  function field(key: keyof MovingForm, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const submit =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "submit";
    try {
      stable.current ||= id ?? crypto.randomUUID();
      let p = await saveMovingDraft(
        createClient(),
        stable.current,
        form,
        previous,
      );
      setPrevious(p);
      if (submit)
        p = await changeMovingPost(createClient(), p, {
          moderation_state: "pending",
        });
      router.push(`/moving?post=${p.id}`);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Your draft could not be saved.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <UIShell live>
      <main
        tabIndex={-1}
        id="main-content"
        className={styles.content}
        style={{ maxWidth: 760, overflowWrap: "anywhere" }}
      >
        <Link href="/moving">Back to moving help</Link>
        <h1>
          {form.kind === "offer"
            ? "Offer a helping hand."
            : "Find an extra pair of hands."}
        </h1>
        <p>
          Save a private draft, then submit it for review. Only approved posts
          appear to other students.
        </p>
        {error && <p role="alert">{error}</p>}
        {loading ? (
          <p role="status">Loading draft…</p>
        ) : !allowed ? (
          <button
            className={styles.secondaryButton}
            onClick={() => setRetry((v) => v + 1)}
          >
            Retry
          </button>
        ) : (
          <form className={styles.panel} onSubmit={save}>
            <fieldset
              disabled={busy}
              style={{ border: 0, padding: 0, display: "grid", gap: 16 }}
            >
              <label className={styles.formField}>
                Post type
                <select
                  className={styles.input}
                  aria-label="Post type"
                  value={form.kind}
                  onChange={(e) => field("kind", e.target.value)}
                >
                  <option value="offer">Offering help</option>
                  <option value="request">Requesting help</option>
                </select>
              </label>
              <label className={styles.formField}>
                Title
                <input
                  className={styles.input}
                  required
                  minLength={3}
                  maxLength={100}
                  value={form.title}
                  onChange={(e) => field("title", e.target.value)}
                />
              </label>
              <label className={styles.formField}>
                Details
                <textarea
                  className={styles.textarea}
                  required
                  maxLength={1000}
                  rows={5}
                  value={form.description}
                  onChange={(e) => field("description", e.target.value)}
                />
              </label>
              <p>
                Keep exact addresses, phone numbers and email addresses out of
                your post. Share pickup details privately in Messages.
              </p>
              <label className={styles.formField}>
                Service
                <select
                  className={styles.input}
                  aria-label="Service"
                  required
                  value={form.category}
                  onChange={(e) => field("category", e.target.value)}
                >
                  <option value="">Choose a service</option>
                  {MOVING_CATEGORIES.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className={styles.formField}>
                General campus area
                <select
                  className={styles.input}
                  aria-label="General campus area"
                  required
                  value={form.area}
                  onChange={(e) => field("area", e.target.value)}
                >
                  <option value="">Choose an area</option>
                  {MOVING_AREAS.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <div className={styles.formGrid}>
                <label className={styles.formField}>
                  Rate type
                  <select
                    className={styles.input}
                    aria-label="Rate type"
                    value={form.rate_type}
                    onChange={(e) => field("rate_type", e.target.value)}
                  >
                    <option value="total">Total</option>
                    <option value="hour">Hourly</option>
                    <option value="free">Free</option>
                  </select>
                </label>
                {form.rate_type !== "free" && (
                  <label className={styles.formField}>
                    Amount (USD)
                    <input
                      className={styles.input}
                      type="number"
                      required
                      min="0.01"
                      max="999999.99"
                      step="0.01"
                      value={form.rate}
                      onChange={(e) => field("rate", e.target.value)}
                    />
                  </label>
                )}
              </div>
              <label className={styles.formField}>
                Date (optional)
                <input
                  className={styles.input}
                  type="date"
                  value={form.scheduled_date}
                  onChange={(e) => field("scheduled_date", e.target.value)}
                />
              </label>
              <label className={styles.formField}>
                Availability (optional)
                <input
                  className={styles.input}
                  maxLength={100}
                  value={form.availability}
                  onChange={(e) => field("availability", e.target.value)}
                  placeholder="For example, Saturday afternoon"
                />
              </label>
              <div className={styles.actions}>
                <button className={styles.secondaryButton} value="draft">
                  Save draft
                </button>
                <button className={styles.primaryButton} value="submit">
                  {busy ? "Saving…" : "Submit for review"}
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </main>
    </UIShell>
  );
}
