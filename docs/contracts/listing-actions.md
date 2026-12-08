# Sold listings and reports

Owners can mark an approved, available listing sold after handoff. The database records the time and removes its availability. The sold detail remains readable to verified students, while Browse and available seller listings exclude it. Students cannot use this permission to approve, block or reactivate listings.

Signed-in students can report a visible listing with a reason and optional details. Only the reporter and trusted moderators can read that report. Each student can have one open report per listing, with a limit of three reports per five minutes. Reporting does not automatically hide content. The owner cannot delete a listing while any report is open. After every report is dismissed, deletion can proceed. The reports and moderator decisions stay in history with an empty listing reference. Blocked listings remain undeletable.

`/reports` shows the student's report history. `/moderation` checks the private moderator-role list before loading open reports. Moderators can dismiss a report or remove its listing, with confirmation before removal. A different moderator must handle reports involving their own listing or a report they submitted. A protected listing-reference table scopes moderator inspection to listings that received reports. Unrelated drafts stay private. Both RPC reviews and direct moderator status updates record a decision through a database trigger. Removal sets blocked status. The function runs as security invoker; RLS and verified-device checks apply to every affected table. There is no new approval operation or service key in the frontend.

## Rollout dependency

The migration requires the reviewed `private.moderators` / `public.is_moderator()` contract from Allan's `feature/moderation` branch. It stops with a clear error if that dependency is absent. That migration was installed only in the disposable local test database for this walkthrough. Neither it nor this migration was applied to shared Supabase.

Review the dependency and report-handling rules before merging or applying migrations. Do not enable the full moderation worker or remove auto-approval just to install this UI. Who receives moderator access is a team decision; no shared users were added to that role.

The deletion RPC still checks device verification and ownership. The report foreign key coordinates concurrent report creation and listing deletion. A database trigger rejects any deletion that would detach an open report. The seller sees a generic review message.

## Checks

37 rolled-back database assertions cover ownership, sold history, private reports, duplicate prevention, spoofed reporters, moderator-only actions, device checks, conflict of interest, limited draft access and automatic audit records. Nine browser checks use real local accounts and the local moderator table. The test rejects hosted URLs and changes moderator membership only in `supabase_db_husky-login-final` through the `colima-husky-tests` Docker context.

Set `ACTIONS_TEST_URL`, `ACTIONS_TEST_SUPABASE_URL`, `ACTIONS_TEST_MAIL_URL` and `ACTIONS_TEST_ANON_KEY` to the local app, Supabase and Mailpit, then run `node --experimental-strip-types tests/listing-actions.e2e.mjs`. `ACTIONS_TEST_SCREENSHOT_DIR` optionally saves full-page images.
