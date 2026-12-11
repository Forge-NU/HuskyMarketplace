"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { loadMoverStatus } from "@/lib/profile/public";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function MoverStatus({ id }: { id: string }) {
  const [available, setAvailable] = useState(false),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    loadMoverStatus(createClient(), id)
      .then((value) => {
        if (active) {
          setAvailable(value);
          setError("");
        }
      })
      .catch((e) => {
        if (active) {
          setAvailable(false);
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, retry]);
  if (loading) return <p role="status">Checking available moving help…</p>;
  if (error)
    return (
      <div className={styles.notice} role="alert">
        <p>{error}</p>
        <button
          className={styles.secondaryButton}
          onClick={() => {
            setLoading(true);
            setRetry((v) => v + 1);
          }}
        >
          Retry moving help
        </button>
      </div>
    );
  if (!available) return null;
  return (
    <section
      className={styles.panel}
      style={{ marginTop: 22 }}
      aria-label="Moving help"
    >
      <h2>Offering moving help</h2>
      <p>View this student’s available services and rates.</p>
      <Link className={styles.secondaryButton} href={`/moving?owner=${id}`}>
        View moving help
      </Link>
    </section>
  );
}
