"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import { movingRate } from "@/lib/moving/model";
import {
  loadMovingDetail,
  changeMovingPost,
  expressMovingInterest,
  updateMovingInterest,
  chooseMovingStudent,
  releaseMovingStudent,
  movingConversation,
  reportMovingPost,
} from "@/lib/moving/service";
import styles from "@/components/ui/marketplace/UI.module.css";
type Detail = Awaited<ReturnType<typeof loadMovingDetail>>;
export default function MovingDetail({ id }: { id: string }) {
  const router = useRouter(),
    lock = useRef(false),
    stable = useRef("");
  const [data, setData] = useState<Detail>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [note, setNote] = useState(""),
    [reason, setReason] = useState(""),
    [page, setPage] = useState(1),
    [retry, setRetry] = useState(0),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true,
      running = false;
    async function refresh() {
      if (running || lock.current || document.hidden) return;
      running = true;
      try {
        const d = await loadMovingDetail(createClient(), id, page);
        if (active) {
          setData(d);
          setError("");
        }
      } catch (e) {
        if (active) {
          setData(undefined);
          setError(
            e instanceof Error ? e.message : "Moving post could not load.",
          );
        }
      } finally {
        running = false;
        if (active) setLoading(false);
      }
    }
    void refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, page, retry]);
  async function act(work: () => Promise<unknown>, success: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice(success);
      setRetry((v) => v + 1);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "This action could not be completed.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const p = data?.post,
    owner = !!p && p.owner_id === data?.userId,
    ownInterest = data?.interests.find((i) => i.user_id === data.userId),
    open = p?.job_state === "open",
    approved = p?.moderation_state === "approved";
  async function chat(student: string) {
    if (!p) return;
    await act(async () => {
      const conversation = await movingConversation(createClient(), p, student);
      router.push(`/messages?thread=${conversation}`);
    }, "");
  }
  return (
    <UIShell live>
      <main
        tabIndex={-1}
        id="main-content"
        className={styles.content}
        style={{ maxWidth: 900, overflowWrap: "anywhere" }}
      >
        <Link href="/moving">Back to moving help</Link>
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => setRetry((v) => v + 1)}
            >
              Refresh post
            </button>
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {loading ? (
          <p role="status">Loading post…</p>
        ) : !p ? (
          <>
            <h1>Post unavailable.</h1>
            <p>This post may be private or no longer available.</p>
          </>
        ) : (
          <>
            <p className={styles.eyebrow}>
              {p.kind === "offer" ? "Offering help" : "Help requested"}
            </p>
            <h1>{p.title}</h1>
            <p>
              <Link href={`/moving?owner=${p.owner_id}`}>{p.owner_name}</Link>
            </p>
            <p>{p.category}</p>
            <p>{p.area}</p>
            <strong>{movingRate(p)}</strong>
            <p style={{ whiteSpace: "pre-wrap" }}>{p.description}</p>
            {p.scheduled_date && <p>Date: {p.scheduled_date}</p>}
            <p>{p.availability}</p>
            <p>
              Status: {owner ? p.moderation_state + " / " : ""}
              {p.job_state}
            </p>
            {owner && p.review_reason && <p>Review note: {p.review_reason}</p>}
            {owner && (
              <section className={styles.panel}>
                <h2>Manage your post</h2>
                <div className={styles.actions}>
                  {open && p.moderation_state === "draft" && (
                    <>
                      <Link
                        className={styles.secondaryButton}
                        href={`/moving?edit=${p.id}`}
                      >
                        Edit draft
                      </Link>
                      <button
                        className={styles.primaryButton}
                        disabled={busy}
                        onClick={() =>
                          act(
                            () =>
                              changeMovingPost(createClient(), p, {
                                moderation_state: "pending",
                              }),
                            "Submitted for review.",
                          )
                        }
                      >
                        Submit for review
                      </button>
                    </>
                  )}
                  {open &&
                    ["pending", "approved"].includes(p.moderation_state) && (
                      <button
                        className={styles.secondaryButton}
                        disabled={busy}
                        onClick={() =>
                          act(
                            () =>
                              changeMovingPost(createClient(), p, {
                                moderation_state: "draft",
                              }),
                            "Post withdrawn. You can edit the private draft.",
                          )
                        }
                      >
                        Withdraw to edit
                      </button>
                    )}
                  {p.job_state === "accepted" && (
                    <button
                      className={styles.primaryButton}
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Mark this task completed? It cannot be reopened.",
                          )
                        )
                          void act(
                            () =>
                              changeMovingPost(createClient(), p, {
                                job_state: "completed",
                              }),
                            "Task completed.",
                          );
                      }}
                    >
                      Mark completed
                    </button>
                  )}
                  {["open", "accepted"].includes(p.job_state) &&
                    ["draft", "approved"].includes(p.moderation_state) && (
                      <button
                        className={styles.secondaryButton}
                        disabled={busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Cancel this post? It cannot be reopened.",
                            )
                          )
                            void act(
                              () =>
                                changeMovingPost(createClient(), p, {
                                  job_state: "cancelled",
                                }),
                              "Post cancelled.",
                            );
                        }}
                      >
                        Cancel post
                      </button>
                    )}
                </div>
                <p>Edits need a new review before the post is visible again.</p>
              </section>
            )}
            {data?.assignment && (
              <section className={styles.panel}>
                <h2>{owner ? "Chosen student" : "You’re selected"}</h2>
                {owner && <p>{data.assignment.name}</p>}
                <p>Agree on the details privately before you meet.</p>
                {p.job_state === "accepted" && (
                  <div className={styles.actions}>
                    {data.assignment.user_id && (
                      <button
                        className={styles.primaryButton}
                        disabled={busy}
                        onClick={() => chat(data.assignment!.user_id!)}
                      >
                        Open messages
                      </button>
                    )}
                    <button
                      className={styles.secondaryButton}
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Release this assignment and reopen the post?",
                          )
                        )
                          void act(
                            () => releaseMovingStudent(createClient(), id),
                            "Assignment released. The post is open again.",
                          );
                      }}
                    >
                      Release assignment
                    </button>
                  </div>
                )}
              </section>
            )}
            {owner && (
              <section className={styles.panel}>
                <h2>Student interest</h2>
                <p>
                  These notes are private to you and the student who sent them.
                </p>
                {!data?.interests.length && <p>No interest yet.</p>}
                {data?.interests.map((i) => (
                  <article
                    key={i.id}
                    style={{
                      borderTop: "1px solid var(--border, #e7dfd5)",
                      paddingBlock: 16,
                    }}
                  >
                    <h3>{i.name}</h3>
                    <p style={{ whiteSpace: "pre-wrap" }}>{i.note}</p>
                    <p>{i.state}</p>
                    {i.state === "interested" && approved && open && (
                      <div className={styles.actions}>
                        <button
                          className={styles.primaryButton}
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(`Choose ${i.name} for this task?`)
                            )
                              void act(
                                () =>
                                  chooseMovingStudent(
                                    createClient(),
                                    p,
                                    i.user_id,
                                  ),
                                "Student chosen.",
                              );
                          }}
                        >
                          Choose student
                        </button>
                        <button
                          className={styles.secondaryButton}
                          disabled={busy}
                          onClick={() => chat(i.user_id)}
                        >
                          Message student
                        </button>
                        <button
                          className={styles.secondaryButton}
                          disabled={busy}
                          onClick={() =>
                            act(
                              () =>
                                updateMovingInterest(
                                  createClient(),
                                  i,
                                  "declined",
                                ),
                              "Interest declined.",
                            )
                          }
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                <nav className={styles.actions} aria-label="Interest pages">
                  <button
                    className={styles.secondaryButton}
                    disabled={page === 1}
                    onClick={() => setPage((v) => v - 1)}
                  >
                    Previous
                  </button>
                  <span>Page {page}</span>
                  <button
                    className={styles.secondaryButton}
                    disabled={page * 25 >= (data?.count ?? 0)}
                    onClick={() => setPage((v) => v + 1)}
                  >
                    Next
                  </button>
                </nav>
              </section>
            )}
            {!owner && approved && (
              <section className={styles.panel}>
                <h2>Your interest</h2>
                {ownInterest ? (
                  <>
                    <p>{ownInterest.state}</p>
                    <p style={{ whiteSpace: "pre-wrap" }}>{ownInterest.note}</p>
                    <div className={styles.actions}>
                      {ownInterest.state === "interested" &&
                        ["open", "accepted"].includes(p.job_state) && (
                          <button
                            className={styles.secondaryButton}
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  "Withdraw your interest? Any assignment to you will be released.",
                                )
                              )
                                void act(
                                  () =>
                                    updateMovingInterest(
                                      createClient(),
                                      ownInterest,
                                      "withdrawn",
                                    ),
                                  "Interest withdrawn.",
                                );
                            }}
                          >
                            Withdraw interest
                          </button>
                        )}
                      {ownInterest.state === "withdrawn" && open && (
                        <button
                          className={styles.primaryButton}
                          disabled={busy}
                          onClick={() =>
                            act(
                              () =>
                                updateMovingInterest(
                                  createClient(),
                                  ownInterest,
                                  "interested",
                                ),
                              "Interest saved.",
                            )
                          }
                        >
                          Express interest again
                        </button>
                      )}
                      {ownInterest.state === "interested" &&
                        (open ||
                          data?.assignment?.user_id === data?.userId) && (
                          <button
                            className={styles.primaryButton}
                            disabled={busy}
                            onClick={() => chat(data!.userId)}
                          >
                            Open messages
                          </button>
                        )}
                    </div>
                  </>
                ) : open ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      stable.current ||= crypto.randomUUID();
                      void act(
                        () =>
                          expressMovingInterest(
                            createClient(),
                            id,
                            stable.current,
                            note,
                          ),
                        "Interest sent. The post owner can now message you.",
                      );
                    }}
                  >
                    <label className={styles.formField}>
                      Note to the student (optional)
                      <textarea
                        className={styles.textarea}
                        maxLength={500}
                        rows={3}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                    <p>Only you and the post owner can see this note.</p>
                    <button className={styles.primaryButton} disabled={busy}>
                      Express interest
                    </button>
                  </form>
                ) : (
                  <p>This post is no longer accepting interest.</p>
                )}
              </section>
            )}
            {!owner && approved && (
              <section className={styles.panel}>
                <h2>Report this post</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(
                      () => reportMovingPost(createClient(), id, reason),
                      "Report saved privately for moderator review.",
                    );
                  }}
                >
                  <label className={styles.formField}>
                    Reason
                    <textarea
                      className={styles.textarea}
                      required
                      maxLength={500}
                      rows={3}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <button className={styles.secondaryButton} disabled={busy}>
                    Send report
                  </button>
                </form>
                <p>
                  Your identity and report are not shared with the post owner.
                </p>
              </section>
            )}
            <Link href="/safety">Read safety tips</Link>
          </>
        )}
      </main>
    </UIShell>
  );
}
