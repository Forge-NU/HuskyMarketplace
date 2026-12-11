"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import OfferCard from "./OfferCard";
import { createClient } from "@/lib/supabase/client";
import { loadOffers, makeOffer, type Offer } from "@/lib/offers/service";
import {
  message,
  priceLabel,
  isApproved,
  type Listing,
} from "@/lib/listings/model";
import { loadListing } from "@/lib/listings/service";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function Offers() {
  const params = useSearchParams(),
    listing = params.get("item");
  const [offers, setOffers] = useState<Offer[]>([]),
    [userId, setUserId] = useState(""),
    [count, setCount] = useState(0),
    [page, setPage] = useState(1),
    [retry, setRetry] = useState(0);
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [amount, setAmount] = useState(""),
    [note, setNote] = useState(""),
    [notice, setNotice] = useState("");
  const [target, setTarget] = useState<{
    id: string;
    item: Listing | null;
    error: string;
  } | null>(null);
  useEffect(() => {
    if (!listing) return;
    let active = true;
    loadListing(createClient(), listing)
      .then((item) => {
        if (active) setTarget({ id: listing, item, error: "" });
      })
      .catch((e) => {
        if (active) setTarget({ id: listing, item: null, error: message(e) });
      });
    return () => {
      active = false;
    };
  }, [listing, retry]);
  const canOffer =
    target?.id === listing &&
    target.item &&
    isApproved(target.item) &&
    target.item.price !== null &&
    target.item.price > 0 &&
    target.item.seller_id !== userId;
  const identity = useRef(""),
    requestId = useRef(""),
    lock = useRef(false);
  useEffect(() => {
    let active = true,
      running = false;
    const client = createClient();
    async function refresh() {
      if (running || document.hidden) return;
      running = true;
      try {
        const result = await loadOffers(client, page);
        if (active) {
          setOffers(result.items);
          setUserId(result.userId);
          identity.current = result.userId;
          setCount(result.count);
          setError("");
        }
      } catch (e) {
        if (active) setError(message(e));
      } finally {
        running = false;
        if (active) setLoading(false);
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 7000);
    const visible = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (
        event === "SIGNED_OUT" ||
        (identity.current &&
          session?.user.id &&
          identity.current !== session.user.id)
      ) {
        active = false;
        setOffers([]);
        setUserId("");
        setError("Your session changed. Reload before managing offers.");
      }
    });
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      data.subscription.unsubscribe();
    };
  }, [page, retry]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!listing || lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    setFormError("");
    requestId.current ||= crypto.randomUUID();
    try {
      await makeOffer(createClient(), requestId.current, listing, amount, note);
      setAmount("");
      setNote("");
      requestId.current = "";
      setNotice(
        "Offer saved. You can manage it below and open Messages to arrange pickup.",
      );
      setRetry((n) => n + 1);
    } catch (e) {
      setFormError(message(e));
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
        style={{ overflowWrap: "anywhere" }}
      >
        <header className={styles.contentHead}>
          <p className={styles.eyebrow}>BUYING & SELLING</p>
          <h1>Offers.</h1>
          <p>Agree on a price, then arrange your campus pickup.</p>
        </header>
        {listing && (
          <section className={styles.panel} style={{ marginBottom: 24 }}>
            <h2>Make an offer</h2>
            {target?.id !== listing ? (
              <p role="status">Loading listing…</p>
            ) : target.error ? (
              <p role="alert">{target.error}</p>
            ) : target.item ? (
              <p>
                {target.item.title} — {priceLabel(target.item.price)}
              </p>
            ) : (
              <p>This listing is unavailable.</p>
            )}
            {target?.item?.seller_id === userId && (
              <p>This is your listing. Manage incoming offers below.</p>
            )}
            <Link href={`/item/${encodeURIComponent(listing)}`}>
              View listing
            </Link>
            <form onSubmit={submit}>
              <div className={styles.formField}>
                <label htmlFor="offer-amount">Offer amount (USD)</label>
                <input
                  id="offer-amount"
                  className={styles.input}
                  inputMode="decimal"
                  required
                  disabled={busy || !canOffer}
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    requestId.current = "";
                  }}
                />
              </div>
              <div className={styles.formField}>
                <label htmlFor="offer-note">Note (optional)</label>
                <textarea
                  id="offer-note"
                  className={styles.textarea}
                  maxLength={500}
                  disabled={busy || !canOffer}
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    requestId.current = "";
                  }}
                />
              </div>
              <button
                className={styles.primaryButton}
                type="submit"
                disabled={busy || !canOffer}
              >
                {busy ? "Sending…" : "Send offer"}
              </button>
            </form>
          </section>
        )}
        {formError && (
          <p className={styles.notice} role="alert">
            {formError}
          </p>
        )}
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className={styles.notice} role="alert">
            {error}{" "}
            <button
              className={styles.secondaryButton}
              onClick={() => setRetry((n) => n + 1)}
            >
              Retry offers
            </button>
          </p>
        )}
        {loading ? (
          <p role="status">Loading offers…</p>
        ) : !error && !offers.length ? (
          <div className={styles.empty}>
            <h2>No offers yet.</h2>
            <p>Open a listing to make an offer.</p>
            <Link href="/browse">Browse listings</Link>
          </div>
        ) : (
          offers.map((o) => (
            <OfferCard
              key={o.id}
              offer={o}
              userId={userId}
              onChange={() => setRetry((n) => n + 1)}
            />
          ))
        )}
        <nav className={styles.tabs} aria-label="Offer pages">
          {page > 1 && (
            <button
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
              onClick={() => {
                setLoading(true);
                setPage((n) => n + 1);
              }}
            >
              Next
            </button>
          )}
        </nav>
        <p className={styles.hint}>
          No online payment or guaranteed reservation. Check condition and agree
          on a public pickup spot before paying.
        </p>
      </main>
    </UIShell>
  );
}
