"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import MoverStatus from "./MoverStatus";
import ProfileAvatar from "@/components/ui/marketplace/ProfileAvatar";
import ListingCards from "@/components/listings/live/ListingCards";
import { createClient } from "@/lib/supabase/client";
import {
  loadSeller,
  loadSellerListings,
  SELLER_PAGE_SIZE,
  type Seller,
} from "@/lib/profile/public";
import { loadProfilePhoto } from "@/lib/profile/photo";
import { message, type Listing } from "@/lib/listings/model";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function SellerProfile({ id }: { id: string }) {
  const [seller, setSeller] = useState<Seller | null>(null),
    [photo, setPhoto] = useState<string | null>(null);
  const [items, setItems] = useState<Listing[]>([]),
    [count, setCount] = useState(0),
    [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [photoError, setPhotoError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const client = createClient(),
          profile = await loadSeller(client, id);
        if (!active) return;
        setSeller(profile);
        if (!profile) {
          setItems([]);
          setError("");
          return;
        }
        const listings = await loadSellerListings(client, id, page);
        if (!active) return;
        setItems(listings.items);
        setCount(listings.count);
        setError("");
        try {
          const url = await loadProfilePhoto(client, id);
          if (active) {
            setPhoto(url);
            setPhotoError("");
          }
        } catch (e) {
          if (active) {
            setPhoto(null);
            setPhotoError(message(e));
          }
        }
      } catch (e) {
        if (active) setError(message(e));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [id, page, retry]);
  function changePage(next: number) {
    setLoading(true);
    setPage(next);
  }
  function reload() {
    setLoading(true);
    setRetry((n) => n + 1);
  }
  const name = seller?.display_name || seller?.username || "Campus seller";
  return (
    <UIShell live>
      <main
        tabIndex={-1}
        id="main-content"
        className={styles.content}
        style={{ overflowWrap: "anywhere" }}
      >
        <Link href="/browse">Browse listings →</Link>
        {loading ? (
          <p role="status">Loading seller profile…</p>
        ) : error ? (
          <div className={styles.notice} role="alert">
            <h1>Profile unavailable.</h1>
            <p>{error}</p>
            <button className={styles.secondaryButton} onClick={reload}>
              Retry profile
            </button>
          </div>
        ) : !seller ? (
          <h1>Seller not found.</h1>
        ) : (
          <>
            <header className={styles.contentHead}>
              <p className={styles.eyebrow}>CAMPUS SELLER</p>
              <h1>Meet {name}.</h1>
            </header>
            <section
              className={`${styles.panel} ${styles.profileBanner}`}
              aria-label="Seller profile"
            >
              <div className={styles.profileAvatar}>
                <ProfileAvatar src={photo} />
              </div>
              <div>
                <h2>{name}</h2>
                <p>@{seller.username}</p>
                {seller.campus_area && (
                  <p>General pickup near {seller.campus_area}</p>
                )}
              </div>
            </section>
            {photoError && (
              <p className={styles.notice} role="status">
                Profile photo unavailable.{" "}
                <button className={styles.secondaryButton} onClick={reload}>
                  Retry photo
                </button>
              </p>
            )}
            <MoverStatus key={id} id={id} />
            {seller.bio && (
              <section className={styles.panel} style={{ marginTop: 22 }}>
                <h2>About {name.split(" ")[0]}</h2>
                <p style={{ whiteSpace: "pre-wrap" }}>{seller.bio}</p>
              </section>
            )}
            <section style={{ marginTop: 32 }} aria-label="Seller listings">
              <div className={styles.sectionHeading}>
                <h2>Available listings</h2>
                <p>
                  {count} {count === 1 ? "listing" : "listings"}
                </p>
              </div>
              {items.length ? (
                <div className={styles.productGrid}>
                  <ListingCards items={items} />
                </div>
              ) : (
                <p className={styles.empty}>
                  {page > 1
                    ? "No listings on this page."
                    : "No available listings right now."}
                </p>
              )}
              <nav aria-label="Seller listing pages" className={styles.tabs}>
                {page > 1 && (
                  <button
                    className={styles.secondaryButton}
                    onClick={() => changePage(page - 1)}
                  >
                    Previous
                  </button>
                )}
                {count > page * SELLER_PAGE_SIZE && (
                  <button
                    className={styles.secondaryButton}
                    onClick={() => changePage(page + 1)}
                  >
                    Next
                  </button>
                )}
              </nav>
            </section>
          </>
        )}
      </main>
    </UIShell>
  );
}
