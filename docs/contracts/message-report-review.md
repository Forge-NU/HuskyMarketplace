# Message report review

Students report a received message from its conversation and see their own report status at `/messages/reports`. Moderators use `/moderation/messages` to dismiss a report or stop the conversation. A different moderator must handle reports involving a moderator's own conversation.

A report captures the actual message body on the server. The student cannot supply or change that snapshot. Moderators receive that one message and the report reason; they do not gain access to the conversation or other messages. Stop records expose only the conversation ID and time to participants, without report evidence or reviewer identity.

Stopping applies to both senders through a restrictive message-insert policy. Existing history stays available. A moderator can lift the stop, but listing availability, verified-device checks and each student's own stop preference still apply. Lifting a stop does not erase the earlier report decision.

Reports are limited to three per five minutes per student. A student can report a given message only once. Snapshot fields and review identity/time are server-controlled; reviewed reports cannot be reopened or edited. Report evidence follows the existing message/account deletion behavior. A moderation stop remains if its report evidence is deleted. Its cleanup foreign keys are checked at transaction end so the existing account/message cascades can finish together. The database tests force those constraints before commit too.

## Review and rollout

This builds on #60 and requires Allan's reviewed moderator-role migration. All new functions use security invoker. The migration has only run in disposable local Supabase; no shared roles, schema or deployment changed.

Review the migration first, then `lib/messages/reports.ts` and `MessageReports.tsx`. After the role and schema changes are reviewed and merged, apply through the CLI with team agreement, deploy and repeat the participant/moderator checks on the hosted app.

## Local checks

The database suite covers private evidence, spoofing, moderator access, conflict of interest, stop/resume, personal preferences, devices, rate limits and account deletion. The browser walkthrough uses separate local reporter, reported student, other student and moderator accounts; it checks the UI, actual database enforcement, report history, mobile overflow and accessibility. Existing messaging checks are rerun.

From `src/frontend`, run `node --experimental-strip-types tests/message-review.e2e.mjs` with `REVIEW_TEST_URL`, `REVIEW_TEST_SUPABASE_URL`, `REVIEW_TEST_MAIL_URL` and `REVIEW_TEST_ANON_KEY` pointing to disposable local services. The script rejects hosted URLs. `REVIEW_TEST_SCREENSHOT_DIR` optionally saves full-page screenshots. Its moderator membership is created only in the named disposable local Docker database.
