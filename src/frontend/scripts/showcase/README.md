# Showcase seed data (#51)

Scripts that create demo accounts and listings for Showcase tabling, and remove
them afterwards.

The first three accounts in `accounts.json` are for logging in at the table. The
others are background sellers that only own listings and moving posts.

Table data is seeded as SQL, run as `postgres` in the SQL Editor, because
`service_role` doesn't have table grants yet (#38). Accounts and photos use the
admin API, which doesn't need table grants.

## Setup

1. Copy `showcase.env.example` to `.env.showcase.local` in this folder and fill it in.
   - `SHOWCASE_SUPABASE_URL`, `SHOWCASE_SERVICE_ROLE_KEY`: from `npx supabase@3.4.0 status`
     for local.
   - `SHOWCASE_EMAIL_LOCAL_PART`: the part before `@` of a Northeastern inbox you can read.
     The demo emails are `<local part>+showcase1@northeastern.edu` and so on, so their
     verification and device codes arrive in that inbox.
   - `SHOWCASE_PASSWORD`: one shared password for the demo accounts.
   - `SHOWCASE_PHOTOS_DIR`: the folder with the listing photos (WebP, under 1 MB each).
     Photos stay outside the repo.
2. Every file named in `listings.json` must be in `SHOWCASE_PHOTOS_DIR`.

## Run locally

From `src/frontend`, with local Supabase running:

```bash
node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/create-accounts.mjs
node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/upload-photos.mjs
node scripts/showcase/generate-seed-sql.mjs > ../../../showcase-seed.sql
```

Then paste `showcase-seed.sql` into local Studio's SQL Editor and run it. If
Studio warns about a table without RLS, choose "Run without RLS": the
`showcase_sellers` table is temporary and only exists inside that query.

In Git Bash on Windows, use `node.exe` instead of `node` if you see
"stdout is not a tty".

## Run on production

Before seeding, run `remove-old-mock-data.sql` once in the production SQL Editor to
remove the old mock listings and accounts. Run its preview `SELECT` on its own first.

1. Create `.env.showcase.production.local` with the production URL and the
   production service role key (Supabase dashboard, Project Settings, API keys).
2. Create one account first and confirm its email reaches your inbox (plus addressing).
3. Run the account and photo scripts with `--production`, for example:
4. Generate the SQL, read it, then run it in the production SQL Editor.
5. If moderation has replaced the auto-approver, the listings wait for the moderation
   worker. Once they're approved, run the SQL again to mark the sold listing.
6. Log in as a moderator (not a demo account) and approve the moving posts on `/moderation/moving`.
6. On each Showcase laptops, log in to the demo accounts with "Keep me signed in". The
   device code goes to the demo email's inbox.

## Clean up after Showcase

```bash
node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/cleanup.mjs
node --env-file=scripts/showcase/.env.showcase.local scripts/showcase/cleanup.mjs --confirm
```

The first command is a dry run that lists what would be deleted. The second deletes it.
On production, use the production env file and add `--production` as well.
