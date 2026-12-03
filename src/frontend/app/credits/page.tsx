import Link from "next/link";
import UIShell from "@/components/ui/marketplace/UIShell";
import { MOVE_IN_PHOTO, CAMPUS_MOVING_SOURCE } from "@/lib/ui/campus";
import styles from "@/components/ui/marketplace/UI.module.css";
export default function CreditsPage() {
  return (
    <UIShell>
      <main tabIndex={-1} id="main-content" className={styles.content}>
        <header className={styles.contentHead}>
          <p className={styles.eyebrow}>IMAGERY</p>
          <h1>Photo credits.</h1>
          <p>
            The photographic prototype uses demo images hosted by Unsplash. No
            demo listing represents an actual item for sale.
          </p>
        </header>
        <div className={styles.panel}>
          <h2>Northeastern move-in</h2>
          <p>
            Photo by {MOVE_IN_PHOTO.credit}.{" "}
            <a href={MOVE_IN_PHOTO.source} target="_blank" rel="noreferrer">
              View original source
            </a>
            .
          </p>
          <p>
            Moving-post illustrations: Alyssa Stone and Ruby Wallau /
            Northeastern University.{" "}
            <a href={CAMPUS_MOVING_SOURCE} target="_blank" rel="noreferrer">
              Back to School 2025 photo gallery
            </a>
            .
          </p>
          <h2>Marketplace sample photos</h2>
          <p>
            Sample imagery is served from{" "}
            <a
              href="https://unsplash.com"
              rel="noopener noreferrer"
              target="_blank"
            >
              Unsplash
            </a>
            . Photographer and individual photo attribution should be reviewed
            and documented before launch.
          </p>
          <Link href="/browse">Browse listings →</Link>
        </div>
      </main>
    </UIShell>
  );
}
