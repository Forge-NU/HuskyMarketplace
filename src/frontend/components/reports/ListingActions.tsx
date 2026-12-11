"use client";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { markSold, reportListing, REPORT_REASONS } from "@/lib/reports/service";
import { message, type Listing } from "@/lib/listings/model";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function ListingActions({
  item,
  owner,
  onChange,
}: {
  item: Listing;
  owner: boolean;
  onChange: () => void;
}) {
  const [confirm, setConfirm] = useState(false),
    [report, setReport] = useState(false),
    [reason, setReason] = useState(""),
    [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const lock = useRef(false);
  async function sold() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await markSold(createClient(), item.id);
      setConfirm(false);
      onChange();
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await reportListing(createClient(), item.id, reason, details);
      setReport(false);
      setDetails("");
      setNotice(
        "Report saved for review. Reporting does not automatically hide a listing.",
      );
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section aria-label="Listing actions">
      {item.status === "sold" && (
        <p className={styles.notice}>Sold. This item is no longer available.</p>
      )}
      {owner && item.status === "approved" && item.is_available && (
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => setConfirm(true)}
        >
          Mark as sold
        </button>
      )}
      {confirm && (
        <div role="alert">
          <p>
            Mark this item sold after your handoff? It will leave Browse and
            your available listings.
          </p>
          <button
            className={styles.primaryButton}
            type="button"
            disabled={busy}
            onClick={sold}
          >
            {busy ? "Saving…" : "Yes, mark sold"}
          </button>
          <button
            className={styles.secondaryButton}
            type="button"
            disabled={busy}
            onClick={() => setConfirm(false)}
          >
            Cancel
          </button>
        </div>
      )}
      {!owner && ["approved", "sold"].includes(item.status) && (
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => setReport((v) => !v)}
        >
          Report listing
        </button>
      )}
      {report && (
        <form onSubmit={submit}>
          <div className={styles.formField}>
            <label htmlFor="report-reason">Reason</label>
            <select
              className={styles.select}
              id="report-reason"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              <option value="">Choose a reason</option>
              {REPORT_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className={styles.formField}>
            <label htmlFor="report-details">Details (optional)</label>
            <textarea
              id="report-details"
              className={styles.textarea}
              maxLength={1000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>
          <p className={styles.hint}>
            Avoid including passwords, codes or exact home addresses. Your
            report is visible only to you and moderators.
          </p>
          <button
            className={styles.primaryButton}
            disabled={busy || !reason}
            type="submit"
          >
            {busy ? "Saving…" : "Submit report"}
          </button>
        </form>
      )}
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.notice} role="status">
          {notice} <Link href="/reports">My reports</Link>
        </p>
      )}
    </section>
  );
}
