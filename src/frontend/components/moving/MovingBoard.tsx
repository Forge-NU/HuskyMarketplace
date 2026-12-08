"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import { createClient } from "@/lib/supabase/client";
import { loadMovingFeed, type MovingRow } from "@/lib/moving/service";
import {
  MOVING_AREAS,
  MOVING_CATEGORIES,
  movingRate,
} from "@/lib/moving/model";
import { CAMPUS_MOVING_PHOTOS, MOVE_IN_PHOTO } from "@/lib/ui/campus";
import MovingEditor from "./MovingEditor";
import moving from "./Moving.module.css";
import MovingDetail from "./MovingDetail";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function MovingBoard() {
  const params = useSearchParams();
  return <MovingContent key={params.get("owner") ?? ""} />;
}
function MovingContent() {
  const params = useSearchParams(),
    post = params.get("post"),
    edit = params.get("edit"),
    kind = params.get("new"),
    owner = params.get("owner") ?? "";
  const [ownerName, setOwnerName] = useState("");
  const [rows, setRows] = useState<MovingRow[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0),
    [moderator, setModerator] = useState(false);
  const [tab, setTab] = useState("offer"),
    [query, setQuery] = useState(""),
    [area, setArea] = useState(""),
    [category, setCategory] = useState(""),
    [page, setPage] = useState(1),
    [count, setCount] = useState(0);
  const activeTab =
    owner && !["offer", "request"].includes(tab) ? "offer" : tab;
  useEffect(() => {
    let active = true;
    createClient()
      .rpc("is_moderator")
      .then(({ data }) => {
        if (active) setModerator(data === true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (post || edit || kind) return;
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      loadMovingFeed(createClient(), {
        tab: activeTab,
        q: query,
        area,
        category,
        page,
        owner: owner || undefined,
      })
        .then((result) => {
          if (active) {
            setRows(result.items);
            setOwnerName(result.ownerName ?? "");
            setCount(result.count);
          }
        })
        .catch((e) => {
          if (active)
            setError(
              e instanceof Error ? e.message : "Moving help could not load.",
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeTab, query, area, category, page, retry, post, edit, kind, owner]);
  if (post) return <MovingDetail key={post} id={post} />;
  if (edit || kind)
    return (
      <MovingEditor
        key={edit ?? kind}
        id={edit}
        kind={kind === "offer" ? "offer" : "request"}
      />
    );
  return (
    <UIShell live>
      <main
        tabIndex={-1}
        id="main-content"
        className={styles.content}
        style={{ overflowWrap: "anywhere" }}
      >
        <p className={styles.eyebrow}>Students helping students</p>
        <h1>
          {owner && ownerName
            ? `Moving help from ${ownerName}.`
            : "Moving help, close to campus."}
        </h1>
        {owner && (
          <p>
            <Link href="/moving">View all students</Link>
          </p>
        )}
        <p>
          Find an extra pair of hands, or offer yours. Agree on the details
          before making a plan.
        </p>
        <div className={styles.actions}>
          <Link className={styles.primaryButton} href="/moving?new=offer">
            Offer help
          </Link>
          <Link className={styles.secondaryButton} href="/moving?new=request">
            Request help
          </Link>
          {moderator && (
            <Link href="/moderation/moving">Review moving posts</Link>
          )}
        </div>
        <figure className={styles.movingHero}>
          <img src={MOVE_IN_PHOTO.src} alt={MOVE_IN_PHOTO.alt} />
          <figcaption className={styles.movingText}>
            <strong>Move-in / move-out</strong>
            <p>A little help goes a long way.</p>
            <a href={MOVE_IN_PHOTO.source}>Photo: {MOVE_IN_PHOTO.credit}</a>
          </figcaption>
        </figure>
        <nav className={styles.actions} aria-label="Moving posts">
          {[
            ["offer", "Students offering help"],
            ["request", "Help requested"],
            ["mine", "My posts"],
            ["interests", "My interest"],
            ["reports", "My reports"],
          ]
            .filter(([value]) => !owner || ["offer", "request"].includes(value))
            .map(([value, label]) => (
              <button
                key={value}
                className={
                  value === activeTab
                    ? styles.primaryButton
                    : styles.secondaryButton
                }
                aria-pressed={value === activeTab}
                onClick={() => {
                  setTab(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
        </nav>
        {!["interests", "reports"].includes(tab) && (
          <div className={moving.filters}>
            <label className={styles.formField}>
              Search moving help
              <input
                className={styles.input}
                type="search"
                maxLength={100}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className={styles.formField}>
              Service
              <select
                className={styles.input}
                aria-label="Service"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All services</option>
                {MOVING_CATEGORIES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className={styles.formField}>
              Area
              <select
                className={styles.input}
                aria-label="Area"
                value={area}
                onChange={(e) => {
                  setArea(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All areas</option>
                {MOVING_AREAS.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {loading ? (
          <p role="status">Loading moving posts…</p>
        ) : error ? (
          <div role="alert">
            <p>{error}</p>
            <button
              className={styles.secondaryButton}
              onClick={() => setRetry((v) => v + 1)}
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            <p>
              {count} {count === 1 ? "post" : "posts"}
            </p>
            {!rows.length && (
              <p>
                No posts here yet. Try another service or area, or create a
                post.
              </p>
            )}
            <div className={styles.movingGrid}>
              {rows.map((row, index) => {
                const p = row.post,
                  photo =
                    CAMPUS_MOVING_PHOTOS[index % CAMPUS_MOVING_PHOTOS.length];
                return (
                  <article
                    className={styles.movingCard}
                    key={p?.id ?? row.interest?.id ?? row.report!.id}
                  >
                    {p ? (
                      <>
                        <img src={photo.src} alt={photo.alt} loading="lazy" />
                        <div className={styles.movingCardBody}>
                          <small>Campus illustration / {photo.credit}</small>
                          <p className={styles.eyebrow}>{p.category}</p>
                          <h2>
                            <Link href={`/moving?post=${p.id}`}>{p.title}</Link>
                          </h2>
                          <p>{p.owner_name}</p>
                          <p>{p.area}</p>
                          <strong>{movingRate(p)}</strong>
                          <p>{p.description}</p>
                          <p>{p.availability}</p>
                          {tab === "mine" && (
                            <p>
                              {p.moderation_state} / {p.job_state}
                            </p>
                          )}
                          {row.report && (
                            <>
                              <p>Report: {row.report.state}</p>
                              <p>{row.report.reason}</p>
                            </>
                          )}
                          {row.interest && (
                            <p>Your interest: {row.interest.state}</p>
                          )}
                          <Link
                            className={styles.secondaryButton}
                            href={`/moving?post=${p.id}`}
                          >
                            View post
                          </Link>
                        </div>
                      </>
                    ) : (
                      <div className={styles.movingCardBody}>
                        <h2>Post unavailable</h2>
                        {row.interest && (
                          <p>Your interest: {row.interest.state}</p>
                        )}
                        {row.report && (
                          <>
                            <p>Report: {row.report.state}</p>
                            <p>{row.report.reason}</p>
                          </>
                        )}
                        <p>This post is no longer visible.</p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            <nav className={styles.actions} aria-label="Moving pages">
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
                disabled={page * 24 >= count}
                onClick={() => setPage((v) => v + 1)}
              >
                Next
              </button>
            </nav>
          </>
        )}
        <section className={styles.panel}>
          <h2>Make a safe plan.</h2>
          <p>
            Meet in public, agree on the task and price, and know your limits
            before lifting. Husky does not handle payments or guarantee
            services.
          </p>
          <Link className={styles.secondaryButton} href="/safety">
            Read safety tips
          </Link>
        </section>
      </main>
    </UIShell>
  );
}
