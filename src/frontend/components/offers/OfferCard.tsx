"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  loadOfferEvents,
  offerConversation,
  respondToOffer,
  offerAmount,
  type Offer,
  type OfferEvent,
} from "@/lib/offers/service";
import { message, priceLabel } from "@/lib/listings/model";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function OfferCard({
  offer,
  userId,
  onChange,
}: {
  offer: Offer;
  userId: string;
  onChange: () => void;
}) {
  const router = useRouter(),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [counter, setCounter] = useState(false),
    [amount, setAmount] = useState(""),
    [note, setNote] = useState("");
  const [history, setHistory] = useState<OfferEvent[] | null>(null),
    [more, setMore] = useState(false),
    [historyVersion, setHistoryVersion] = useState(0),
    [confirm, setConfirm] = useState<"accepted" | "withdrawn" | null>(null);
  const available =
    !!offer.listings &&
    offer.listings.status === "approved" &&
    offer.listings.is_available &&
    offer.buyer_id &&
    offer.seller_id;
  const open = ["pending", "countered"].includes(offer.state),
    recipient = offer.proposed_by !== userId;
  async function respond(
    action: "accepted" | "declined" | "withdrawn" | "countered",
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (
        action === "countered" &&
        offerAmount(amount) === Number(offer.amount)
      )
        throw new Error("Enter a different amount, or accept this offer.");
      await respondToOffer(createClient(), offer, userId, action, amount, note);
      setCounter(false);
      setConfirm(null);
      onChange();
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function events(older = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const rows = await loadOfferEvents(
        createClient(),
        offer.id,
        older ? history?.at(-1)?.version : undefined,
      );
      setHistory((previous) => (older ? [...(previous ?? []), ...rows] : rows));
      setMore(rows.length === 50);
      setHistoryVersion(offer.version);
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function chat() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const id = await offerConversation(createClient(), offer, userId);
      router.push(`/messages?thread=${id}`);
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const stateLabel =
    offer.state === "pending"
      ? recipient
        ? "Your response needed"
        : "Awaiting their response"
      : offer.state === "countered"
        ? recipient
          ? "Counteroffer received"
          : "Counteroffer sent"
        : offer.state === "accepted"
          ? "Price agreed"
          : offer.state === "declined"
            ? "Declined"
            : "Withdrawn";
  return (
    <article
      className={styles.panel}
      style={{ marginBottom: 16 }}
      aria-label={`Offer for ${offer.listings?.title ?? "unavailable listing"}`}
    >
      <p className={styles.eyebrow}>
        {offer.buyer_id === userId ? "BUYING" : "SELLING"}
      </p>
      <h2>
        {offer.listings ? (
          <Link href={`/item/${offer.listings.id}`}>
            {offer.listings.title}
          </Link>
        ) : (
          "Listing unavailable"
        )}
      </h2>
      <p>{offer.contact}</p>
      <div className={styles.detailPrice}>
        {priceLabel(Number(offer.amount))}
      </div>
      <p>{stateLabel}</p>
      {offer.note && (
        <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {offer.note}
        </p>
      )}
      <p className={styles.hint}>
        {new Date(offer.updated_at).toLocaleString()}
      </p>
      {offer.state === "accepted" && (
        <p className={styles.notice}>
          Price agreed. Arrange pickup in Messages. The seller marks sold after
          handoff; this does not take payment or automatically reserve the
          listing.
        </p>
      )}
      {!available && (
        <p className={styles.hint}>
          The listing or account is unavailable. New agreements and
          counteroffers are closed.
        </p>
      )}
      <div className={styles.formActions}>
        {available && open && recipient && (
          <>
            <button
              className={styles.primaryButton}
              disabled={busy}
              onClick={() => setConfirm("accepted")}
            >
              Accept
            </button>
            <button
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => void respond("declined")}
            >
              Decline
            </button>
            <button
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => {
                setCounter((v) => !v);
                setAmount("");
                setNote("");
              }}
            >
              Counter
            </button>
          </>
        )}
        {open && !recipient && (
          <button
            className={styles.secondaryButton}
            disabled={busy}
            onClick={() => setConfirm("withdrawn")}
          >
            Withdraw offer
          </button>
        )}
        {offer.state === "accepted" && offer.buyer_id && offer.seller_id && (
          <button
            className={styles.secondaryButton}
            disabled={busy}
            onClick={() => setConfirm("withdrawn")}
          >
            Cancel agreement
          </button>
        )}
        {offer.listing_id && offer.buyer_id && offer.seller_id && (
          <button
            className={styles.secondaryButton}
            disabled={busy}
            onClick={chat}
          >
            Open Messages
          </button>
        )}
        <button
          className={styles.secondaryButton}
          disabled={busy}
          onClick={() =>
            history && historyVersion === offer.version
              ? setHistory(null)
              : void events()
          }
        >
          {history && historyVersion !== offer.version
            ? "Refresh history"
            : history
              ? "Hide history"
              : "Offer history"}
        </button>
      </div>
      {confirm && (
        <div className={styles.notice} role="alert">
          <p>
            {confirm === "accepted"
              ? `Agree to ${priceLabel(Number(offer.amount))}? Confirm item condition and pickup before paying.`
              : "Withdraw this offer or cancel the agreement? This will be recorded in its history."}
          </p>
          <button
            className={styles.secondaryButton}
            disabled={busy}
            onClick={() => void respond(confirm)}
          >
            {confirm === "accepted"
              ? "Confirm acceptance"
              : "Confirm withdrawal"}
          </button>
          <button
            className={styles.secondaryButton}
            disabled={busy}
            onClick={() => setConfirm(null)}
          >
            Keep offer
          </button>
        </div>
      )}
      {counter && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void respond("countered");
          }}
        >
          <div className={styles.formField}>
            <label htmlFor={`counter-${offer.id}`}>Counteroffer (USD)</label>
            <input
              id={`counter-${offer.id}`}
              className={styles.input}
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy}
            />
          </div>
          <div className={styles.formField}>
            <label htmlFor={`note-${offer.id}`}>Note (optional)</label>
            <textarea
              id={`note-${offer.id}`}
              className={styles.textarea}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </div>
          <button
            className={styles.primaryButton}
            disabled={busy}
            type="submit"
          >
            Send counteroffer
          </button>
        </form>
      )}
      {error && (
        <p className={styles.notice} role="alert">
          {error}{" "}
          <button
            className={styles.secondaryButton}
            onClick={() => {
              setError("");
              onChange();
            }}
          >
            Refresh offer
          </button>
        </p>
      )}
      {history && (
        <section aria-label="Offer history">
          <h3>Offer history</h3>
          <ol>
            {history.map((e) => (
              <li key={e.version}>
                <strong>
                  {e.state} — {priceLabel(Number(e.amount))}
                </strong>
                <p>{e.note}</p>
                <time dateTime={e.created_at}>
                  {new Date(e.created_at).toLocaleString()}
                </time>
              </li>
            ))}
          </ol>
          {more && (
            <button
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => void events(true)}
            >
              Older changes
            </button>
          )}
        </section>
      )}
    </article>
  );
}
