# Supabase

Migrations run once, in filename order. Apply shared changes with the CLI only after review, merge and team agreement. Nothing in the test workflow deploys or migrates a hosted project.

## Local checks

Use Docker and a disposable local project. `db reset` deletes that project's local data; keep it separate from any local work you need to preserve.

```bash
npx --yes supabase@3.4.0 start
npx --yes supabase@3.4.0 db reset
npx --yes supabase@3.4.0 test db supabase/tests/database
```

Use the explicit test directory. The connected feature branch has 18 pgTAP files and 395 assertions. Fixtures roll back, including tests that enable device enforcement. A fresh installation leaves the device gate inactive, as intended by its staged-rollout migration.

For the connected browser walkthroughs, enable the gate **only in the disposable local database**, then run the frontend runner from the repository root:

```bash
docker exec supabase_db_software-team-3 psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'UPDATE private.device_verification_settings SET enabled=true;'
npx --yes supabase@3.4.0 status --output json > /tmp/husky-local-status.json
python3 scripts/test-moving-race.py
node scripts/test-marketplace.mjs /tmp/husky-local-status.json
```

If your local project has another ID, use its database-container name and set `HUSKY_TEST_DB_CONTAINER` for the browser runner. `DOCKER_CONTEXT` selects a separate local Docker runtime when needed. The runner rejects hosted HTTP origins and reads only the public client key from the local status file. Keep that file outside Git; it also contains local administrative keys.

Local Auth requires confirmation and uses the eight-digit code templates in `templates/`. Mailpit captures email at http://127.0.0.1:54324 and does not send to real inboxes. On macOS, keep the project under a path mounted into Docker; otherwise email-template file mounts can become empty directories. These local email and quota settings do not change hosted SMTP.

## Migration dependencies

- The baseline is `20261104093657_remote_schema.sql`; the earlier signup-function migration is retained in its original order.
- Listing workflow, RPC and private Storage migrations precede the device, profile and Saved migrations.
- `20261128000001_moderators.sql` is copied unchanged from Allan's moderation branch (`6bcd0ed`). It defines private role membership and the authenticated `is_moderator()` lookup. It assigns no moderators and does not enable AI moderation.
- Messages precede offers; moving help extends conversations. Listing reports, moving review and message review require the moderator-role migration.
- Photo editing preserves the draft/submission workflow and deletes files through the Storage API.

PR #69 isolates the moderator prerequisite. PR #68 follows the connected feature stack and includes the workflow search-path fix and the post-lock assignment recheck. The deterministic race test uses two authenticated local sessions and verifies a withdrawn interest cannot become an assignment.

The fresh-install rehearsal and browser suite use only these checked-in migrations. They do not install an extra dependency through the SQL Editor. The role and consumer migrations still need review before shared rollout.

## Shared migration rollout

From the exact reviewed release checkout:

```bash
npx --yes supabase@3.4.0 link --project-ref <reviewed-project-ref>
npx --yes supabase@3.4.0 migration list --remote
npx --yes supabase@3.4.0 db push --remote --dry-run
```

Check every pending filename, its contents and its prerequisites before approving a write. The moderator prerequisite must precede its consumers. Review existing report data for duplicate open reports before the new unique index, and verify grants and policies against the target schema. A clean local replay does not prove that a populated hosted database has no conflicting data.

Only after review, merge and team agreement:

```bash
npx --yes supabase@3.4.0 db push --remote
```

Do not use the dashboard SQL Editor to install migrations: it leaves migration history out of sync. Do not run a blanket push from an unreviewed feature branch. Never use `db reset --remote`.

## Existing baseline history

Jayden recorded the baseline after #36 merged. Check that `20261104093657` is already in the remote migration history; do not repeat the one-time repair. The December 1 release also recorded the reviewed device, public-profile, profile-photo and Saved-permission changes. Verify the actual history before a later release instead of assuming this note is current.

`seed.sql` contains local categories and runs during local reset. Synthetic browser/database fixtures must never be copied into shared Supabase. Showcase data is a separate reviewed task in #51.
