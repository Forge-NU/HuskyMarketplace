"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import {
  loadMovingReview,
  reviewMovingPost,
  resolveMovingReport,
} from "@/lib/moving/service";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function MovingReview() {
  const [reports, setReports] = useState(false),
    [page, setPage] = useState(1),
    [retry, setRetry] = useState(0),
    [data, setData] = useState<Awaited<ReturnType<typeof loadMovingReview>>>(),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [reasons, setReasons] = useState<Record<string, string>>({});
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    loadMovingReview(createClient(), page, reports)
      .then((d) => {
        if (active) {
          setData(d);
          setError("");
        }
      })
      .catch((e) => {
        if (active) {
          setData(undefined);
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, reports, retry]);
  async function act(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
      setRetry((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review could not be saved.");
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
        style={{ maxWidth: 900, overflowWrap: "anywhere" }}
      >
        <Link href="/moving">Back to moving help</Link>
        <h1>Moving review</h1>
        <nav className={styles.actions} aria-label="Review queue">
          <button
            className={styles.secondaryButton}
            aria-pressed={!reports}
            onClick={() => {
              setReports(false);
              setPage(1);
            }}
          >
            Pending posts
          </button>
          <button
            className={styles.secondaryButton}
            aria-pressed={reports}
            onClick={() => {
              setReports(true);
              setPage(1);
            }}
          >
            Reports
          </button>
        </nav>
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button
              className={styles.secondaryButton}
              onClick={() => setRetry((v) => v + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {loading ? (
          <p role="status">Loading review queue…</p>
        ) : (
          data && (
            <>
              <p>{data.count} awaiting review</p>
              {data.posts.map((p) => (
                <article key={p.id} className={styles.panel}>
                  <h2>{p.title}</h2>
                  <p>
                    {p.kind} / {p.category} / {p.area}
                  </p>
                  <p style={{ whiteSpace: "pre-wrap" }}>{p.description}</p>
                  <Link href={`/moving?post=${p.id}`}>View post</Link>
                  <label className={styles.formField}>
                    Blocking reason
                    <textarea
                      className={styles.textarea}
                      maxLength={300}
                      value={reasons[p.id] ?? ""}
                      onChange={(e) =>
                        setReasons((r) => ({ ...r, [p.id]: e.target.value }))
                      }
                    />
                  </label>
                  <div className={styles.actions}>
                    <button
                      className={styles.primaryButton}
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Approve this post for other students to see?",
                          )
                        )
                          void act(() =>
                            reviewMovingPost(createClient(), p, "approved"),
                          );
                      }}
                    >
                      Approve
                    </button>
                    <button
                      className={styles.secondaryButton}
                      disabled={busy || !reasons[p.id]?.trim()}
                      onClick={() =>
                        act(() =>
                          reviewMovingPost(
                            createClient(),
                            p,
                            "blocked",
                            reasons[p.id],
                          ),
                        )
                      }
                    >
                      Block post
                    </button>
                  </div>
                </article>
              ))}
              {data.reports.map((r) => (
                <article className={styles.panel} key={r.id}>
                  <h2>{r.moving_posts?.title ?? "Post unavailable"}</h2>
                  <p style={{ whiteSpace: "pre-wrap" }}>{r.reason}</p>
                  <Link href={`/moving?post=${r.post_id}`}>View post</Link>
                  <div className={styles.actions}>
                    <button
                      className={styles.secondaryButton}
                      disabled={busy}
                      onClick={() =>
                        act(() =>
                          resolveMovingReport(createClient(), r.id, "dismiss"),
                        )
                      }
                    >
                      Dismiss report
                    </button>
                    <button
                      className={styles.primaryButton}
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm("Remove this post from moving help?")
                        )
                          void act(() =>
                            resolveMovingReport(createClient(), r.id, "remove"),
                          );
                      }}
                    >
                      Remove post
                    </button>
                  </div>
                </article>
              ))}
              <nav className={styles.actions} aria-label="Review pages">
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
                  disabled={page * 25 >= data.count}
                  onClick={() => setPage((v) => v + 1)}
                >
                  Next
                </button>
              </nav>
            </>
          )
        )}
      </main>
    </UIShell>
  );
}
