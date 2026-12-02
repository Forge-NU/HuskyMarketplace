"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import {
  loadMessageReports,
  resolveMessageReport,
  resumeConversation,
} from "@/lib/messages/reports";
import styles from "@/components/ui/marketplace/UI.module.css";
const statuses: Record<string, string> = {
  open: "Waiting for review",
  dismissed: "Reviewed",
  actioned: "Action taken",
};
export default function MessageReports({
  review = false,
}: {
  review?: boolean;
}) {
  const [page, setPage] = useState(1),
    [stopped, setStopped] = useState(false),
    [data, setData] =
      useState<Awaited<ReturnType<typeof loadMessageReports>>>(),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    loadMessageReports(createClient(), review, page, stopped)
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
  }, [review, page, stopped, retry]);
  async function act(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice("Review saved.");
      setLoading(true);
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
        <Link href="/messages">Back to Messages</Link>
        <h1>{review ? "Message report review." : "Your message reports."}</h1>
        <p>
          {review
            ? "Only the reported message is included here. The rest of the conversation stays private."
            : "Your reports stay private to you and moderators. You can stop messages from the conversation while a report is reviewed."}
        </p>
        {!review && data?.moderator && (
          <p>
            <Link href="/moderation/messages">Review message reports</Link>
          </p>
        )}
        {review && (
          <nav className={styles.actions} aria-label="Message review queue">
            <button
              className={styles.secondaryButton}
              aria-pressed={!stopped}
              onClick={() => {
                setStopped(false);
                setPage(1);
                setLoading(true);
              }}
            >
              Open reports
            </button>
            <button
              className={styles.secondaryButton}
              aria-pressed={stopped}
              onClick={() => {
                setStopped(true);
                setPage(1);
                setLoading(true);
              }}
            >
              Stopped conversations
            </button>
          </nav>
        )}
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button
              className={styles.secondaryButton}
              onClick={() => {
                setLoading(true);
                setRetry((v) => v + 1);
              }}
            >
              Retry
            </button>
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {loading ? (
          <p role="status">Loading reports…</p>
        ) : (
          data && (
            <>
              <p>
                {data.count}{" "}
                {stopped
                  ? data.count === 1
                    ? "stopped conversation"
                    : "stopped conversations"
                  : data.count === 1
                    ? "report"
                    : "reports"}
              </p>
              {!data.count && <p>Nothing here yet.</p>}
              {data.reports.map((r) => (
                <article
                  className={styles.panel}
                  style={{ marginBottom: 16 }}
                  key={r.id}
                >
                  <h2>Reported message</h2>
                  <blockquote style={{ whiteSpace: "pre-wrap" }}>
                    {r.reported_content}
                  </blockquote>
                  <h3>Reason</h3>
                  <p style={{ whiteSpace: "pre-wrap" }}>{r.reason}</p>
                  <p>Status: {statuses[r.status] ?? r.status}</p>
                  <p>Reported {new Date(r.created_at).toLocaleString()}</p>
                  {review &&
                  (r.reporter_id === data.userId ||
                    r.reported_sender === data.userId) ? (
                    <p>Another moderator must review this report.</p>
                  ) : review ? (
                    <div className={styles.actions}>
                      <button
                        className={styles.secondaryButton}
                        disabled={busy}
                        onClick={() =>
                          act(() =>
                            resolveMessageReport(
                              createClient(),
                              r.id,
                              "dismiss",
                            ),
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
                            window.confirm(
                              "Stop new messages for both students in this conversation? Existing history stays available.",
                            )
                          )
                            void act(() =>
                              resolveMessageReport(
                                createClient(),
                                r.id,
                                "stop",
                              ),
                            );
                        }}
                      >
                        Stop conversation
                      </button>
                    </div>
                  ) : (
                    <Link href={`/messages?thread=${r.conversation_id}`}>
                      Open your conversation
                    </Link>
                  )}
                </article>
              ))}
              {data.stops.map((s) => (
                <article
                  key={s.conversation_id}
                  data-conversation-id={s.conversation_id}
                  className={styles.panel}
                  style={{ marginBottom: 16 }}
                >
                  <h2>Stopped conversation</h2>
                  <p>Stopped {new Date(s.created_at).toLocaleString()}</p>
                  <button
                    className={styles.secondaryButton}
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Remove the moderation stop? Listing availability and each student's own stop setting still apply.",
                        )
                      )
                        void act(() =>
                          resumeConversation(createClient(), s.conversation_id),
                        );
                    }}
                  >
                    Allow messages again
                  </button>
                </article>
              ))}
              <nav className={styles.actions} aria-label="Report pages">
                <button
                  className={styles.secondaryButton}
                  disabled={page === 1}
                  onClick={() => {
                    setPage((v) => v - 1);
                    setLoading(true);
                  }}
                >
                  Previous
                </button>
                <span>Page {page}</span>
                <button
                  className={styles.secondaryButton}
                  disabled={page * 25 >= data.count}
                  onClick={() => {
                    setPage((v) => v + 1);
                    setLoading(true);
                  }}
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
