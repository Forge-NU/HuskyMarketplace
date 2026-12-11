"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import { BUCKET, photoPaths, message, priceLabel } from "@/lib/listings/model";
import {
  loadInbox,
  loadMessages,
  mergeMessages,
  messageAccount,
  readMessages,
  sendMessage,
  startConversation,
  setBlocked,
  reportMessage,
  type Message,
  type Thread,
} from "@/lib/messages/service";
import styles from "@/components/ui/marketplace/UI.module.css";
import chat from "./Messages.module.css";
function time(value: string) {
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
export default function Messenger() {
  const params = useSearchParams(),
    router = useRouter();
  const itemId = params.get("item"),
    threadId = params.get("thread");
  const [threads, setThreads] = useState<Thread[]>([]),
    [current, setCurrent] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]),
    [userId, setUserId] = useState("");
  const [loading, setLoading] = useState(true),
    [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState(""),
    [historyError, setHistoryError] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, { text: string; id: string }>
  >({});
  const [sending, setSending] = useState(false),
    [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0),
    [retry, setRetry] = useState(0),
    [older, setOlder] = useState(false);
  const [photo, setPhoto] = useState("");
  const [actionBusy, setActionBusy] = useState(false),
    [actionNotice, setActionNotice] = useState("");
  const [reportId, setReportId] = useState(""),
    [reason, setReason] = useState("");
  const viewer = useRef(""),
    historyFor = useRef("");
  const active = useRef(""),
    epoch = useRef(0),
    sendLock = useRef(false);
  const log = useRef<HTMLDivElement>(null),
    atBottom = useRef(true);
  const id = current?.id ?? "";
  useEffect(() => {
    const client = createClient();
    let cancelled = false,
      running = false;
    const version = ++epoch.current;
    async function refresh(initial: boolean) {
      if (running || document.hidden) return;
      running = true;
      try {
        const account = await messageAccount(client);
        let selected = threadId;
        if (itemId) {
          selected = await startConversation(client, itemId);
          if (!cancelled)
            router.replace(`/messages?thread=${selected}`, { scroll: false });
        }
        const inbox = await loadInbox(client, account, offset);
        let chosen =
          inbox.find((t) => t.id === (selected || active.current)) ?? null;
        if (!chosen && (selected || active.current)) {
          chosen =
            (
              await loadInbox(client, account, 0, selected || active.current)
            )[0] ?? null;
          if (selected && !chosen)
            throw new Error("This conversation is unavailable.");
        }
        chosen ??= inbox[0] ?? null;
        if (cancelled) return;
        viewer.current = account;
        setUserId(account);
        setThreads(inbox);
        setCurrent(chosen);
        setError("");
        if (chosen && chosen.id !== active.current) {
          active.current = chosen.id;
          setMessages([]);
          setHistoryLoading(true);
          setHistoryError("");
          setOlder(false);
          historyFor.current = "";
          setReportId("");
          setReason("");
          setActionNotice("");
          atBottom.current = true;
        }
      } catch (e) {
        if (!cancelled) setError(message(e));
      } finally {
        running = false;
        if (!cancelled && initial) setLoading(false);
      }
    }
    void refresh(true);
    const timer = setInterval(() => void refresh(false), 5000);
    const visible = () => void refresh(false);
    document.addEventListener("visibilitychange", visible);
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (
        event === "SIGNED_OUT" ||
        (viewer.current &&
          session?.user.id &&
          viewer.current !== session.user.id)
      ) {
        cancelled = true;
        ++epoch.current;
        active.current = "";
        setThreads([]);
        setMessages([]);
        setDrafts({});
        setCurrent(null);
        router.replace("/login");
      }
    });
    return () => {
      cancelled = true;
      epoch.current = version + 1;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      data.subscription.unsubscribe();
    };
  }, [itemId, threadId, offset, retry, router]);
  useEffect(() => {
    if (!id || !userId) return;
    const client = createClient();
    let cancelled = false,
      running = false;
    async function refresh() {
      if (running || document.hidden) return;
      running = true;
      try {
        const rows = await loadMessages(client, id);
        if (cancelled) return;
        setMessages((previous) => mergeMessages(previous, rows));
        if (historyFor.current !== id) {
          setOlder(rows.length === 50);
          historyFor.current = id;
        }
        setHistoryError("");
        await readMessages(
          client,
          id,
          userId,
          rows
            .filter((m) => !m.is_read && m.sender_id !== userId)
            .map((m) => m.id),
        );
        if (!cancelled)
          setThreads((previous) =>
            previous.map((t) => (t.id === id ? { ...t, unread: 0 } : t)),
          );
      } catch (e) {
        if (!cancelled) setHistoryError(message(e));
      } finally {
        running = false;
        if (!cancelled) setHistoryLoading(false);
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    const visible = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [id, userId, retry]);
  const listing = current?.listing;
  const cover = listing ? photoPaths(listing)[0] : undefined;
  useEffect(() => {
    const client = createClient();
    let cancelled = false;
    async function load() {
      let url = "";
      if (cover) {
        const result = await client.storage
          .from(BUCKET)
          .createSignedUrl(cover, 300);
        if (!result.error) url = result.data.signedUrl;
      }
      if (!cancelled) setPhoto(url);
    }
    void load();
    const timer = setInterval(() => void load(), 240000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [cover]);
  useEffect(() => {
    if (atBottom.current && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  async function send(e: FormEvent) {
    const client = createClient();
    e.preventDefault();
    const draft = drafts[id];
    if (!draft?.text.trim() || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    const version = epoch.current,
      target = id;
    try {
      const sent = await sendMessage(
        client,
        target,
        draft.id,
        draft.text,
        userId,
      );
      if (epoch.current !== version) return;
      if (active.current === target) {
        setMessages((previous) => mergeMessages(previous, [sent]));
        atBottom.current = true;
      }
      setDrafts((previous) =>
        previous[target]?.id === draft.id
          ? { ...previous, [target]: { text: "", id: crypto.randomUUID() } }
          : previous,
      );
      setThreads((previous) =>
        previous
          .map((t) =>
            t.id === target
              ? { ...t, last_message: sent, activity_at: sent.created_at }
              : t,
          )
          .sort((a, b) => b.activity_at.localeCompare(a.activity_at)),
      );
      setHistoryError("");
    } catch (e) {
      if (epoch.current === version) setHistoryError(message(e));
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }
  async function moreMessages() {
    const client = createClient();
    if (!messages.length || historyLoading) return;
    setHistoryLoading(true);
    const target = id;
    try {
      const rows = await loadMessages(client, id, messages[0]);
      if (active.current !== target) return;
      atBottom.current = false;
      setMessages((previous) => mergeMessages(rows, previous));
      setOlder(rows.length === 50);
      await readMessages(
        client,
        id,
        userId,
        rows
          .filter((m) => !m.is_read && m.sender_id !== userId)
          .map((m) => m.id),
      );
      if (active.current !== target) return;
      setHistoryError("");
    } catch (e) {
      if (active.current === target) setHistoryError(message(e));
    } finally {
      if (active.current === target) setHistoryLoading(false);
    }
  }
  const filtered = threads.filter((t) =>
    `${t.contact} ${t.listing?.title ?? t.moving?.title ?? ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const canSend =
    !current?.moderation_stopped &&
    (current?.can_message ??
      (!!listing && listing.status === "approved" && listing.is_available)) &&
    current?.buyer_id &&
    current.seller_id &&
    !current.buyer_blocked &&
    !current.seller_blocked;
  const ownBlocked =
    current &&
    (userId === current.buyer_id
      ? current.buyer_blocked
      : current.seller_blocked);
  async function block() {
    const client = createClient();
    if (!current || actionBusy) return;
    const target = current.id;
    setActionBusy(true);
    try {
      const changed = await setBlocked(client, current, userId, !ownBlocked);
      if (active.current !== target) return;
      setCurrent(changed);
      setActionNotice(
        ownBlocked
          ? "Messaging resumed."
          : "Messages stopped. You can resume them here.",
      );
    } catch (e) {
      if (active.current === target) setActionNotice(message(e));
    } finally {
      setActionBusy(false);
    }
  }
  async function report(e: FormEvent) {
    const client = createClient();
    e.preventDefault();
    if (actionBusy) return;
    const target = id;
    setActionBusy(true);
    try {
      await reportMessage(client, reportId, reason, userId);
      if (active.current !== target) return;
      setReportId("");
      setReason("");
      setActionNotice(
        "Report saved. You can also stop messages from this conversation.",
      );
    } catch (e) {
      if (active.current === target) setActionNotice(message(e));
    } finally {
      setActionBusy(false);
    }
  }
  return (
    <UIShell live>
      <main tabIndex={-1} id="main-content" className={styles.content}>
        <header className={styles.contentHead}>
          <p className={styles.eyebrow}>CAMPUS CONVERSATIONS</p>
          <h1>Messages.</h1>
          <p>Keep pickup plans in one place.</p>
          <Link href="/messages/reports">Your message reports</Link>
        </header>
        {error && (
          <p className={styles.notice} role="alert">
            {error}{" "}
            <button onClick={() => setRetry((n) => n + 1)}>Retry inbox</button>
          </p>
        )}
        {loading ? (
          <p role="status">Loading inbox…</p>
        ) : (
          <div className={`${styles.panel} ${styles.inbox}`}>
            <aside className={styles.inboxSidebar} aria-label="Conversations">
              <div className={styles.inboxSidebarHead}>
                <h2>Inbox</h2>
                <input
                  className={styles.input}
                  aria-label="Search conversations on this page"
                  placeholder="Search conversations"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {!error && !filtered.length && (
                <p className={styles.inboxEmpty}>
                  {query
                    ? "No conversations match on this page."
                    : "No conversations yet. Open a listing to message its seller."}
                </p>
              )}
              {filtered.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={`${styles.thread} ${t.id === id ? styles.threadActive : ""}`}
                  aria-pressed={t.id === id}
                  onClick={() =>
                    router.replace(`/messages?thread=${t.id}`, {
                      scroll: false,
                    })
                  }
                >
                  <span className={styles.sellerAvatar}>
                    {t.contact.slice(0, 2).toUpperCase()}
                  </span>
                  <span className={styles.threadCopy}>
                    <strong>
                      {t.contact}{" "}
                      {t.unread > 0 && (
                        <span className={styles.unreadBadge}>Unread</span>
                      )}
                    </strong>
                    <span>
                      {t.listing?.title ??
                        t.moving?.title ??
                        "Post unavailable"}
                    </span>
                    <span>
                      {t.last_message?.content ?? "Start a conversation"}
                    </span>
                    <time dateTime={t.activity_at} className={chat.time}>
                      {time(t.activity_at)}
                    </time>
                  </span>
                </button>
              ))}
              <div className={chat.pages}>
                {offset > 0 && (
                  <button onClick={() => setOffset((n) => n - 25)}>
                    Previous conversations
                  </button>
                )}
                {threads.length === 25 && (
                  <button onClick={() => setOffset((n) => n + 25)}>
                    More conversations
                  </button>
                )}
              </div>
            </aside>
            <section
              className={styles.conversation}
              aria-label="Selected conversation"
            >
              {current ? (
                <>
                  <header className={styles.conversationHead}>
                    <strong>{current.contact}</strong>
                    <button
                      type="button"
                      className={chat.textButton}
                      disabled={actionBusy}
                      onClick={block}
                    >
                      {ownBlocked ? "Resume messages" : "Stop messages"}
                    </button>
                    {listing ? (
                      <Link
                        className={styles.conversationListing}
                        href={`/item/${listing.id}`}
                      >
                        {photo && (
                          <img
                            src={photo}
                            alt=""
                            onError={() => setPhoto("")}
                          />
                        )}
                        <div>
                          <strong>{listing.title}</strong>
                          <span>{priceLabel(listing.price)}</span>
                          <p>{listing.description}</p>
                        </div>
                        <span className={styles.listingChip}>View item</span>
                      </Link>
                    ) : current.moving ? (
                      <Link
                        className={styles.conversationListing}
                        href={`/moving?post=${current.moving.id}`}
                      >
                        <div>
                          <strong>{current.moving.title}</strong>
                          <p>{current.moving.description}</p>
                        </div>
                        <span>View moving post</span>
                      </Link>
                    ) : (
                      <p className={styles.hint}>
                        Listing unavailable. Your conversation history is still
                        here.
                      </p>
                    )}
                  </header>
                  <div
                    className={styles.messages}
                    ref={log}
                    role="log"
                    aria-label="Conversation messages"
                    onScroll={() => {
                      const el = log.current;
                      if (el)
                        atBottom.current =
                          el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                    }}
                  >
                    {older && (
                      <button disabled={historyLoading} onClick={moreMessages}>
                        Older messages
                      </button>
                    )}
                    {historyLoading && <p role="status">Loading messages…</p>}
                    {!historyLoading && !messages.length && !historyError && (
                      <p className={styles.hint}>
                        Say hello and arrange a pickup.
                      </p>
                    )}
                    {messages.map((m) => (
                      <div
                        key={m.id}
                        className={`${styles.bubble} ${m.sender_id === userId ? styles.bubbleMe : ""} ${chat.bubble}`}
                      >
                        <p>{m.content}</p>
                        <time className={chat.time} dateTime={m.created_at}>
                          {time(m.created_at)}
                        </time>
                        {m.sender_id !== userId && (
                          <button
                            type="button"
                            className={chat.textButton}
                            onClick={() => {
                              setReportId(m.id);
                              setReason("");
                              setActionNotice("");
                            }}
                          >
                            Report message
                          </button>
                        )}
                        {m.sender_id === userId && (
                          <span className={chat.time}>
                            {m.is_read ? "Read" : "Sent"}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  {actionNotice && (
                    <p className={styles.notice} role="status">
                      {actionNotice}
                    </p>
                  )}
                  {reportId && (
                    <form className={chat.report} onSubmit={report}>
                      <label htmlFor="report-reason">
                        Why are you reporting this message?
                      </label>
                      <textarea
                        id="report-reason"
                        className={styles.textarea}
                        maxLength={500}
                        required
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                      <button
                        className={styles.primaryButton}
                        disabled={actionBusy || !reason.trim()}
                        type="submit"
                      >
                        Save report
                      </button>
                      <button
                        className={styles.secondaryButton}
                        type="button"
                        onClick={() => setReportId("")}
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                  {historyError && (
                    <p className={styles.notice} role="alert">
                      {historyError}{" "}
                      <button onClick={() => setRetry((n) => n + 1)}>
                        Retry messages
                      </button>
                    </p>
                  )}
                  {current.moderation_stopped && (
                    <p role="status" className={styles.notice}>
                      New messages were stopped by moderation. Your conversation
                      history is still here.
                    </p>
                  )}
                  {!canSend && (
                    <p className={styles.notice}>
                      This conversation is closed. Messages may have been
                      stopped, or the listing or account is unavailable.
                    </p>
                  )}
                  <form className={styles.reply} onSubmit={send}>
                    <input
                      className={styles.input}
                      aria-label="New message"
                      placeholder="Write a message…"
                      maxLength={1000}
                      disabled={!canSend || sending}
                      value={drafts[id]?.text ?? ""}
                      onChange={(e) =>
                        setDrafts((previous) => ({
                          ...previous,
                          [id]: {
                            text: e.target.value,
                            id: crypto.randomUUID(),
                          },
                        }))
                      }
                    />
                    <button
                      type="submit"
                      className={styles.primaryButton}
                      disabled={!canSend || sending || !drafts[id]?.text.trim()}
                    >
                      {sending ? "Sending…" : "Send"}
                    </button>
                  </form>
                </>
              ) : (
                <div className={styles.empty}>
                  <h2>
                    {error
                      ? "Inbox unavailable."
                      : "Your conversations start here."}
                  </h2>
                  <p>
                    {error
                      ? "Use Retry inbox to load your conversations."
                      : "Find something you like, then message the seller."}
                  </p>
                  <Link href="/browse" className={styles.primaryButton}>
                    Browse listings
                  </Link>
                </div>
              )}
            </section>
          </div>
        )}
        <p className={styles.hint}>
          Messages refresh while this page is open. Keep payments and personal
          details private. <Link href="/safety">Safety tips</Link>
        </p>
      </main>
    </UIShell>
  );
}
