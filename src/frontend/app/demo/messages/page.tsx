"use client";
/* eslint-disable @next/next/no-img-element */
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import {
  type DemoThread,
  type DemoOffer,
  SAMPLE_THREADS,
  getStored,
  KEYS,
  setStored,
  PHOTO_LISTINGS,
  sellerForListing,
  getPhoto,
} from "@/lib/ui/demo-data";
import {
  addLocalMessage,
  markThreadRead,
  sortThreads,
} from "@/lib/ui/demo-messages";
import styles from "@/components/ui/marketplace/UI.module.css";
function Messenger() {
  const params = useSearchParams();
  const [tab, setTab] = useState(
    params.get("tab") === "offers" || params.has("offer")
      ? "offers"
      : "messages",
  );
  const [threads, setThreads] = useState<DemoThread[]>(SAMPLE_THREADS);
  const [active, setActive] = useState("chair");
  const [text, setText] = useState(""),
    [query, setQuery] = useState(""),
    [offers, setOffers] = useState<DemoOffer[]>([]),
    [amount, setAmount] = useState(""),
    [note, setNote] = useState(""),
    [notice, setNotice] = useState("");
  const messageLog = useRef<HTMLDivElement>(null);
  const targetId = Number(params.get("item") || params.get("offer") || "0");
  useEffect(() => {
    const stored = getStored<DemoThread[]>(KEYS.conversations, SAMPLE_THREADS);
    const original = Array.isArray(stored) ? stored : SAMPLE_THREADS;
    const id = Number(params.get("item") || "0");
    const selectedId =
      id > 0
        ? (original.find((t) => t.listingId === id)?.id ?? `item-${id}`)
        : "chair";
    const t = sortThreads(
      markThreadRead(original, selectedId, new Date().toISOString()),
    );
    if (original.some((thread) => thread.id === selectedId && thread.unread))
      setStored(KEYS.conversations, t);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate the browser-local messaging prototype after mount.
    setThreads(t);
    setOffers(getStored<DemoOffer[]>(KEYS.offers, []));
    if (id > 0) {
      const match = t.find((x) => x.listingId === id);
      if (match) setActive(match.id);
      else {
        const s = sellerForListing(id),
          thread = {
            id: `item-${id}`,
            listingId: id,
            contact: s?.name || "Campus seller",
            initials: s?.initials || "CS",
            unread: false,
            messages: [] as DemoThread["messages"],
          };
        const merged = [thread, ...t];
        setThreads(merged);
        setStored(KEYS.conversations, merged);
        setActive(thread.id);
      }
    }
  }, [params]);
  const current = threads.find((x) => x.id === active);
  const listing = PHOTO_LISTINGS.find((x) => x.id === current?.listingId);
  useEffect(() => {
    const log = messageLog.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [active, current?.messages.length]);
  const filtered = sortThreads(threads).filter((x) =>
    `${x.contact} ${PHOTO_LISTINGS.find((i) => i.id === x.listingId)?.title || ""} ${x.messages.map((m) => m.text).join(" ")}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || !current) return;
    const now = new Date();
    const next = addLocalMessage(
      threads,
      current.id,
      text,
      now.toISOString(),
      now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
    );
    if (!setStored(KEYS.conversations, next)) {
      setNotice(
        "Device storage is full. Your message was not saved. Please try again.",
      );
      return;
    }
    setThreads(next);
    setNotice("");
    setText("");
  }
  function openThread(id: string) {
    const next = markThreadRead(threads, id, new Date().toISOString());
    if (!setStored(KEYS.conversations, next)) {
      setNotice("Could not save read status on this device.");
    }
    setThreads(next);
    setActive(id);
  }
  function offer(e: FormEvent) {
    e.preventDefault();
    const listingId = targetId || current?.listingId || 0;
    if (!listingId || !Number.isFinite(+amount) || +amount <= 0) {
      setNotice("Choose a listing and enter a valid amount.");
      return;
    }
    const created: DemoOffer = {
      id: crypto.randomUUID(),
      listingId,
      amount: +amount,
      note: note.trim(),
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    const next = [created, ...offers];
    setOffers(next);
    setStored(KEYS.offers, next);
    setAmount("");
    setNote("");
    setNotice("Demo offer saved in this browser. It was not sent.");
  }
  return (
    <UIShell>
      <main tabIndex={-1} id="main-content" className={styles.content}>
        <header className={styles.contentHead}>
          <p className={styles.eyebrow}>CAMPUS CONVERSATIONS</p>
          <h1>Messages &amp; offers.</h1>
          <p>
            Keep conversations and offers organized. This prototype stores demo
            messages on your device only.
          </p>
        </header>
        <div className={styles.tabs}>
          <button
            type="button"
            className={tab === "messages" ? styles.tabActive : ""}
            aria-pressed={tab === "messages"}
            onClick={() => setTab("messages")}
          >
            Messages
          </button>
          <button
            type="button"
            className={tab === "offers" ? styles.tabActive : ""}
            aria-pressed={tab === "offers"}
            onClick={() => setTab("offers")}
          >
            Offers
          </button>
        </div>
        {tab === "messages" ? (
          <div className={`${styles.panel} ${styles.inbox}`}>
            <aside className={styles.inboxSidebar}>
              <div className={styles.inboxSidebarHead}>
                <h2>Inbox</h2>
                <input
                  className={styles.input}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search conversations"
                  aria-label="Search conversations"
                />
              </div>
              {!filtered.length && (
                <p className={styles.inboxEmpty} role="status">
                  No conversations match your search.
                </p>
              )}
              {filtered.map((t) => (
                <button
                  className={`${styles.thread} ${t.id === active ? styles.threadActive : ""}`}
                  type="button"
                  key={t.id}
                  aria-pressed={t.id === active}
                  onClick={() => openThread(t.id)}
                >
                  <span className={styles.sellerAvatar}>{t.initials}</span>
                  <span className={styles.threadCopy}>
                    <strong>
                      {t.contact}
                      {t.unread && (
                        <span className={styles.unreadBadge}>Unread</span>
                      )}
                    </strong>
                    <span>
                      {PHOTO_LISTINGS.find((x) => x.id === t.listingId)
                        ?.title || "Campus find"}
                    </span>
                    <span>
                      {t.messages.at(-1)?.text || "Start a conversation"}
                    </span>
                  </span>
                </button>
              ))}
            </aside>
            <section className={styles.conversation}>
              {current ? (
                <>
                  <header className={styles.conversationHead}>
                    <div className={styles.conversationContact}>
                      <strong>{current.contact}</strong>
                      <span className={styles.hint}>
                        {current.lastReadAt
                          ? "Read on this device"
                          : "Local demo conversation"}
                      </span>
                    </div>
                    {listing ? (
                      <Link
                        className={styles.conversationListing}
                        href={`/demo/item/${listing.id}`}
                        aria-label={`Open ${listing.title}`}
                      >
                        <img src={getPhoto(listing, 200)} alt="" />
                        <div>
                          <strong>{listing.title}</strong>
                          <span>
                            {listing.price === 0 ? "Free" : `$${listing.price}`}{" "}
                            · {listing.condition}
                          </span>
                          <p>
                            {listing.description ||
                              `Pickup near ${listing.area}`}
                          </p>
                        </div>
                        <span className={styles.listingChip}>View item</span>
                      </Link>
                    ) : (
                      <p className={styles.hint}>
                        Listing no longer available.
                      </p>
                    )}
                  </header>
                  <div
                    ref={messageLog}
                    className={styles.messages}
                    role="log"
                    aria-label="Conversation messages"
                  >
                    {current.messages.map((m, i) => (
                      <div
                        key={i}
                        className={`${styles.bubble} ${m.from === "me" ? styles.bubbleMe : ""}`}
                      >
                        {m.text}
                        <div style={{ fontSize: 10, marginTop: 5 }}>
                          {m.time}
                        </div>
                      </div>
                    ))}
                    {current.messages.at(-1)?.from === "me" && (
                      <p className={styles.localMessageStatus}>
                        Saved on this device · Not delivered
                      </p>
                    )}
                    {!current.messages.length && (
                      <p className={styles.hint}>
                        No demo messages yet. Start the conversation below.
                      </p>
                    )}
                  </div>
                  {notice && (
                    <p className={styles.notice} role="status">
                      {notice}
                    </p>
                  )}
                  <form className={styles.reply} onSubmit={send}>
                    <input
                      className={styles.input}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      maxLength={1000}
                      placeholder="Write a demo message..."
                      aria-label="New message"
                      required
                    />
                    <button className={styles.primaryButton} type="submit">
                      Send
                    </button>
                  </form>
                </>
              ) : (
                <div className={styles.empty}>Select a conversation.</div>
              )}
            </section>
          </div>
        ) : (
          <div className={styles.split}>
            <div className={styles.panel}>
              <h2>Make a demo offer</h2>
              <p className={styles.hint}>
                {targetId > 0
                  ? `For ${PHOTO_LISTINGS.find((x) => x.id === targetId)?.title || "the selected listing"}`
                  : "Choose a listing before submitting an offer."}
              </p>
              <form onSubmit={offer}>
                <div className={styles.formField}>
                  <label className={styles.inputLabel} htmlFor="offer-amount">
                    Offer amount (USD)
                  </label>
                  <input
                    id="offer-amount"
                    type="number"
                    min="1"
                    step="1"
                    required
                    className={styles.input}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
                <div className={styles.formField}>
                  <label className={styles.inputLabel} htmlFor="offer-note">
                    Message (optional)
                  </label>
                  <textarea
                    id="offer-note"
                    className={styles.textarea}
                    rows={4}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className={styles.primaryButton}
                  disabled={targetId <= 0}
                >
                  Save demo offer
                </button>
              </form>
              {notice && (
                <p role="status" className={styles.notice}>
                  {notice}
                </p>
              )}
            </div>
            <div className={styles.panel}>
              <h2>My offers</h2>
              {offers.length ? (
                offers.map((o) => (
                  <article
                    key={o.id}
                    style={{
                      borderBottom: "1px solid #eee",
                      padding: "14px 0",
                    }}
                  >
                    <Link href={`/demo/item/${o.listingId}`}>
                      <strong>
                        {PHOTO_LISTINGS.find((x) => x.id === o.listingId)
                          ?.title || `Listing ${o.listingId}`}
                      </strong>
                    </Link>
                    <p>
                      ${o.amount} · {o.status}
                    </p>
                    <p className={styles.hint}>{o.note || "No message"}</p>
                  </article>
                ))
              ) : (
                <p className={styles.hint}>
                  No demo offers yet. Open an item and select Make an offer.
                </p>
              )}
            </div>
          </div>
        )}
        <p className={styles.notice}>
          These demo conversations and offers are never delivered to anyone.
          Real messaging, access controls, reporting and moderation need backend
          integration.
        </p>
      </main>
    </UIShell>
  );
}
export default function MessagesPage() {
  return (
    <Suspense>
      <Messenger />
    </Suspense>
  );
}
