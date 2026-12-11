"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import { loadReports, resolveReport, type Report } from "@/lib/reports/service";
import { message } from "@/lib/listings/model";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function Reports({
  moderator = false,
}: {
  moderator?: boolean;
}) {
  const [rows, setRows] = useState<Report[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [page, setPage] = useState(1),
    [count, setCount] = useState(0),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState("");
  const lock = useRef(false);
  const [confirm, setConfirm] = useState("");
  useEffect(() => {
    let active = true;
    loadReports(createClient(), page, moderator)
      .then((data) => {
        if (active) {
          setRows(data.items);
          setCount(data.count);
          setError("");
        }
      })
      .catch((e) => {
        if (active) {
          setRows([]);
          setCount(0);
          setError(message(e));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, moderator, retry]);
  async function resolve(id: string, action: "dismiss" | "remove") {
    if (lock.current) return;
    lock.current = true;
    setBusy(id);
    setError("");
    try {
      await resolveReport(createClient(), id, action);
      setConfirm("");
      setRetry((n) => n + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  return (
    <UIShell live>
      <main
        tabIndex={-1}
        id="main-content"
        className={styles.content}
        style={{ overflowWrap: "anywhere" }}
      >
        <header className={styles.contentHead}>
          <p className={styles.eyebrow}>
            {moderator ? "MODERATION" : "YOUR ACCOUNT"}
          </p>
          <h1>{moderator ? "Listing reports." : "My reports."}</h1>
          <p>
            {moderator
              ? "Review the listing and report before deciding. Removal blocks the listing; dismissal leaves it unchanged."
              : "Track reports you have submitted. Only you and moderators can see them."}
          </p>
        </header>
        {error && (
          <p className={styles.notice} role="alert">
            {error}{" "}
            <button onClick={() => setRetry((n) => n + 1)}>
              Retry reports
            </button>
          </p>
        )}
        {loading ? (
          <p role="status">Loading reports…</p>
        ) : !error && !rows.length ? (
          <p className={styles.empty}>
            {moderator ? "No open reports." : "No reports yet."}
          </p>
        ) : (
          rows.map((r) => (
            <article
              className={styles.panel}
              key={r.id}
              data-report-id={r.id}
              style={{ marginBottom: 16 }}
            >
              <h2>{r.reason}</h2>
              <p style={{ whiteSpace: "pre-wrap" }}>{r.description}</p>
              <p className={styles.hint}>
                {new Date(r.created_at).toLocaleString()} — {r.status}
              </p>
              {r.listing_id && (
                <Link href={`/item/${r.listing_id}`}>View listing</Link>
              )}
              {moderator && (
                <div className={styles.formActions}>
                  <button
                    className={styles.secondaryButton}
                    disabled={!!busy}
                    onClick={() => void resolve(r.id, "dismiss")}
                  >
                    Dismiss report
                  </button>
                  <button
                    className={styles.secondaryButton}
                    disabled={!!busy}
                    onClick={() => setConfirm(r.id)}
                  >
                    Remove listing
                  </button>
                  {confirm === r.id && (
                    <div role="alert">
                      <p>Block this listing? It will be removed from Browse.</p>
                      <button
                        className={styles.secondaryButton}
                        disabled={!!busy}
                        onClick={() => void resolve(r.id, "remove")}
                      >
                        {busy === r.id ? "Removing…" : "Confirm removal"}
                      </button>
                      <button
                        className={styles.secondaryButton}
                        onClick={() => setConfirm("")}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </article>
          ))
        )}
        <nav className={styles.tabs} aria-label="Report pages">
          {page > 1 && (
            <button
              className={styles.secondaryButton}
              onClick={() => {
                setLoading(true);
                setPage((n) => n - 1);
              }}
            >
              Previous
            </button>
          )}
          {count > page * 25 && (
            <button
              className={styles.secondaryButton}
              onClick={() => {
                setLoading(true);
                setPage((n) => n + 1);
              }}
            >
              Next
            </button>
          )}
        </nav>
        <Link href="/account">Account settings</Link>
      </main>
    </UIShell>
  );
}
