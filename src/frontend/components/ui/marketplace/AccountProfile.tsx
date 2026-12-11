"use client";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ChangeEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import UIShell from "./UIShell";
import ProfileAvatar from "./ProfileAvatar";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images/compressImage";
import { isHeicFile } from "@/lib/images/heic";
import { loadProfile, saveProfile } from "@/lib/profile/service";
import {
  loadProfilePhoto,
  saveProfilePhoto,
  removeProfilePhoto,
  PROFILE_PHOTO_UPDATED,
} from "@/lib/profile/photo";
import {
  profileComplete,
  type AccountProfile as Profile,
} from "@/lib/profile/model";
import styles from "./UI.module.css";
export default function AccountProfile({ setup = false }: { setup?: boolean }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [photoBusy, setPhotoBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [retry, setRetry] = useState(0),
    [preview, setPreview] = useState("");
  const [savedPhoto, setSavedPhoto] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const lock = useRef(false),
    photoInput = useRef<HTMLInputElement>(null),
    urls = useRef<string[]>([]);
  useEffect(() => {
    let active = true;
    loadProfile(createClient())
      .then((p) => {
        if (active) {
          setProfile({
            ...p,
            username:
              setup &&
              !profileComplete(p) &&
              /^husky_[0-9a-f]{18}$/.test(p.username)
                ? ""
                : p.username,
          });
          setError("");
          void loadProfilePhoto(createClient(), p.userId)
            .then((url) => {
              if (active) setSavedPhoto(url);
            })
            .catch((e) => {
              if (active) setPhotoError(e.message);
            });
        }
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error ? e.message : "Could not load your profile.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [retry, setup]);
  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );
  async function choosePhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || lock.current) return;
    lock.current = true;
    setPhotoBusy(true);
    setError("");
    try {
      if (
        !(
          ["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
          isHeicFile(file)
        ) ||
        file.size <= 0 ||
        file.size > 12 * 1024 * 1024
      )
        throw new Error("Choose a JPEG, PNG, WebP, or HEIC photo up to 12 MB.");
      const compressed = await compressImage(file, {
        maxWidthOrHeight: 512,
        maxSizeMB: 0.15,
        fileType: "image/webp",
        useWebWorker: false,
      });
      if (compressed.size > 256 * 1024)
        throw new Error("This photo is still too large. Try a smaller image.");
      const url = URL.createObjectURL(compressed);
      urls.current.push(url);
      setPreview(url);
      setSelectedPhoto(compressed);
      setRemovePhoto(false);
      setPhotoError("");
      setNotice("Photo ready. Save your profile to upload it.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not process your photo.",
      );
    } finally {
      lock.current = false;
      setPhotoBusy(false);
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!profile || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await saveProfile(createClient(), profile);
      setProfile(saved);
      if (selectedPhoto || removePhoto) {
        try {
          if (selectedPhoto) {
            setSavedPhoto(
              await saveProfilePhoto(
                createClient(),
                saved.userId,
                selectedPhoto,
              ),
            );
          } else {
            await removeProfilePhoto(createClient(), saved.userId);
            setSavedPhoto(null);
          }
          setSelectedPhoto(null);
          setRemovePhoto(false);
          setPreview("");
          setPhotoError("");
          window.dispatchEvent(new Event(PROFILE_PHOTO_UPDATED));
        } catch (e) {
          throw new Error(
            `Profile details saved. ${e instanceof Error ? e.message : "Your photo could not be saved. Please retry."}`,
          );
        }
      }
      if (setup) {
        router.replace("/");
        router.refresh();
      } else setNotice("Profile saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your profile.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function logout() {
    const { error } = await createClient().auth.signOut();
    if (error) {
      setError("Could not sign out. Please retry.");
      return;
    }
    router.replace("/login");
    router.refresh();
  }
  return (
    <UIShell live>
      <main
        tabIndex={-1}
        id="main-content"
        className={`${styles.content} ${styles.profileContent}`}
      >
        <div className={styles.setupLayout}>
          <header className={styles.setupIntro}>
            <p className={styles.eyebrow}>
              {setup ? "YOUR CAMPUS INTRODUCTION" : "YOUR ACCOUNT"}
            </p>
            <h1>{setup ? "Make it feel like you." : "Edit your profile."}</h1>
            <p>
              A photo, a little about you, and a name your campus will know.
            </p>
            {!setup && (
              <div className={styles.formActions}>
                {profile && (
                  <Link
                    className={styles.secondaryButton}
                    href={`/seller/${profile.userId}`}
                  >
                    View public profile
                  </Link>
                )}
                <Link className={styles.secondaryButton} href="/reports">
                  My reports
                </Link>
                <Link className={styles.secondaryButton} href="/my-listings">
                  My listings
                </Link>
                <button
                  className={styles.secondaryButton}
                  type="button"
                  onClick={logout}
                >
                  Sign out
                </button>
              </div>
            )}
          </header>
          <section className={`${styles.panel} ${styles.profileEditor}`}>
            {loading ? (
              <p role="status">Loading your profile…</p>
            ) : profile ? (
              <form onSubmit={save}>
                <fieldset
                  disabled={busy || photoBusy}
                  className={styles.profileFields}
                >
                  <div className={styles.profilePhotoRow}>
                    <button
                      className={styles.profilePhotoButton}
                      type="button"
                      onClick={() => photoInput.current?.click()}
                      aria-label="Choose a profile photo"
                    >
                      <ProfileAvatar
                        src={removePhoto ? null : preview || savedPhoto}
                      />
                      <span>Change photo</span>
                    </button>
                    <div>
                      <strong>
                        {profile.displayName || "Your display name"}
                      </strong>
                      <p className={styles.hint}>
                        @{profile.username || "your_username"}
                      </p>
                      <button
                        className={styles.secondaryButton}
                        type="button"
                        onClick={() => photoInput.current?.click()}
                      >
                        {photoBusy ? "Compressing…" : "Choose photo"}
                      </button>
                      {(selectedPhoto || savedPhoto) && !removePhoto && (
                        <button
                          className={styles.textButton}
                          type="button"
                          onClick={() => {
                            setPreview("");
                            if (selectedPhoto) setSelectedPhoto(null);
                            else setRemovePhoto(true);
                            setNotice("");
                          }}
                        >
                          {selectedPhoto
                            ? "Discard selected photo"
                            : "Remove photo"}
                        </button>
                      )}
                      {removePhoto && (
                        <button
                          type="button"
                          className={styles.textButton}
                          onClick={() => setRemovePhoto(false)}
                        >
                          Undo photo removal
                        </button>
                      )}
                      <p className={styles.hint}>
                        JPEG, PNG or WebP. Compressed before upload.
                      </p>
                    </div>
                    <input
                      ref={photoInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                      onChange={choosePhoto}
                      hidden
                    />
                  </div>
                  <p className={styles.photoPreviewNote}>
                    Optional · Your saved photo is visible to signed-in,
                    verified students.
                  </p>
                  {photoError && (
                    <div>
                      <p role="alert" className={styles.error}>
                        {photoError}
                      </p>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={async () => {
                          try {
                            setSavedPhoto(
                              await loadProfilePhoto(
                                createClient(),
                                profile.userId,
                              ),
                            );
                            setPhotoError("");
                          } catch (e) {
                            setPhotoError(
                              e instanceof Error
                                ? e.message
                                : "Your photo could not load. Please retry.",
                            );
                          }
                        }}
                      >
                        Retry photo
                      </button>
                    </div>
                  )}
                  <div className={styles.profileDetailsGrid}>
                    <div className={styles.formField}>
                      <label
                        className={styles.inputLabel}
                        htmlFor="display-name"
                      >
                        Display name
                      </label>
                      <input
                        className={styles.input}
                        id="display-name"
                        autoComplete="name"
                        required
                        minLength={2}
                        maxLength={60}
                        placeholder="What should we call you?"
                        value={profile.displayName}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            displayName: e.target.value,
                          })
                        }
                      />
                      <p className={styles.hint}>
                        How you appear to other students.
                      </p>
                    </div>
                    <div className={styles.formField}>
                      <label className={styles.inputLabel} htmlFor="username">
                        Username
                      </label>
                      <div className={styles.usernameInput}>
                        <span aria-hidden="true">@</span>
                        <input
                          className={styles.input}
                          id="username"
                          autoComplete="username"
                          autoCapitalize="none"
                          spellCheck={false}
                          required
                          pattern="[a-zA-Z0-9_]{3,24}"
                          minLength={3}
                          maxLength={24}
                          value={profile.username}
                          onChange={(e) =>
                            setProfile({
                              ...profile,
                              username: e.target.value.toLowerCase(),
                            })
                          }
                          aria-describedby="username-help"
                        />
                      </div>
                      <p id="username-help" className={styles.hint}>
                        Unique to you. 3–24 letters, numbers or underscores.
                      </p>
                    </div>
                  </div>
                  <div className={styles.formField}>
                    <label className={styles.inputLabel} htmlFor="campus">
                      Campus
                    </label>
                    <select
                      className={styles.input}
                      id="campus"
                      required
                      value={profile.campus || ""}
                      onChange={(e) =>
                        setProfile({ ...profile, campus: e.target.value })
                      }
                    >
                      <option value="">Choose your campus</option>
                      <option>Boston</option>
                      <option>Oakland</option>
                      <option>London</option>
                      <option>Other Northeastern campus</option>
                    </select>
                  </div>
                  <div className={styles.formField}>
                    <label className={styles.inputLabel} htmlFor="schoolYear">
                      School year
                    </label>
                    <select
                      className={styles.input}
                      id="schoolYear"
                      required
                      value={profile.schoolYear || ""}
                      onChange={(e) =>
                        setProfile({ ...profile, schoolYear: e.target.value })
                      }
                    >
                      <option value="">Choose your school year</option>
                      <option>First year</option>
                      <option>Second year</option>
                      <option>Third year</option>
                      <option>Fourth year</option>
                      <option>Fifth year or later</option>
                      <option>Graduate student</option>
                    </select>
                  </div>{" "}
                  <div className={styles.formField}>
                    <label className={styles.inputLabel} htmlFor="bio">
                      Bio <span className={styles.hint}>(optional)</span>
                    </label>
                    <textarea
                      className={styles.textarea}
                      id="bio"
                      rows={3}
                      maxLength={200}
                      placeholder="Your year, interests, or what you’re usually looking for…"
                      value={profile.bio}
                      onChange={(e) =>
                        setProfile({ ...profile, bio: e.target.value })
                      }
                      aria-describedby="bio-count"
                    />
                    <p id="bio-count" className={styles.hint}>
                      {profile.bio.length}/200 · Keep personal contact details
                      out of your bio.
                    </p>
                  </div>
                  <div className={styles.profileDetailsGrid}>
                    <div className={styles.formField}>
                      <label
                        className={styles.inputLabel}
                        htmlFor="school-email"
                      >
                        School email
                      </label>
                      <input
                        className={styles.input}
                        id="school-email"
                        type="email"
                        readOnly
                        value={profile.email}
                      />
                      <p className={styles.hint}>
                        {profile.emailVerified
                          ? "Email verified · Used for sign-in."
                          : "Email not verified."}
                      </p>
                    </div>
                    <div className={styles.formField}>
                      <label
                        className={styles.inputLabel}
                        htmlFor="campus-area"
                      >
                        Campus area{" "}
                        <span className={styles.hint}>(optional)</span>
                      </label>
                      <select
                        className={styles.input}
                        id="campus-area"
                        value={profile.area}
                        onChange={(e) =>
                          setProfile({ ...profile, area: e.target.value })
                        }
                      >
                        <option value="">Prefer not to say</option>
                        {[
                          "Fenway",
                          "West Village",
                          "East Village",
                          "LightView",
                          "Ruggles",
                          "Other near campus",
                        ].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button className={styles.primaryButton} type="submit">
                    {busy
                      ? "Saving…"
                      : setup
                        ? "Save and explore"
                        : "Save profile"}
                  </button>
                </fieldset>
              </form>
            ) : (
              <button
                className={styles.secondaryButton}
                onClick={() => {
                  setLoading(true);
                  setRetry((x) => x + 1);
                }}
              >
                Retry
              </button>
            )}
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className={styles.hint}>
                {notice}
              </p>
            )}
          </section>
        </div>
      </main>
    </UIShell>
  );
}
