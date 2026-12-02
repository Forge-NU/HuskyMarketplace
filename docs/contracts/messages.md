# Listing messages

`/messages` uses Supabase. The browser-local messages and offers preview is at `/demo/messages`; demo item links stay there.

## Data and access

- One conversation per listing, buyer and seller. RLS checks the actual seller and requires an approved, available listing before a buyer can start it.
- Only those two students can read the conversation and messages. Existing verified-device policies still apply. Clients cannot add participants, change senders, edit message content, delete history or set timestamps.
- Sending is limited to 1,000 characters and ten messages per minute per student. Starting conversations is limited to five per minute. The database serializes these checks.
- Sends use a stable message ID, so retrying an uncertain response does not send a second copy. Only the recipient can set a received message to read.
- Either participant can stop messages in that conversation. Both can still read its history; each controls only their own stop/resume preference. This does not block someone across all listings.
- A participant can report a received message. Reports are private to the reporter. #66 adds moderator access to the reported message snapshot, a review queue and conversation stops; see [message report review](message-report-review.md). A team member still needs to own review before launch.
- Deleted or hidden listings retain the conversation but close sending. Deleted accounts clear their participant reference and close sending. Existing sender foreign keys still remove that account's messages when the account is deleted.

## Retrieval

The inbox returns 25 conversations, ordered by the latest message or conversation creation time. Message history loads 50 at a time, using timestamp and ID cursors for older history. Open pages poll every five seconds and refresh on return to the tab. Failed refreshes keep the last successful history. This does not provide push notifications or background delivery alerts.

## Migration

`20261201155847_listing_messages.sql` is for review and has only been run locally. Existing unlinked conversations are preserved; the migration does not guess their listing or participants. The old participant table remains private and is not used by this flow. All new functions use security invoker.

Merge and apply the reviewed migration before deploying this frontend. Do not apply it through the dashboard while the PR is under review. Confirm report ownership and run the two-account hosted walkthrough before closing #27.

## Local checks

Run `npm test`, `npx next typegen`, `npx tsc --noEmit`, lint on changed code and `npm run build` in `src/frontend`. Run `supabase/tests/database/10_messages.test.sql` against disposable local Supabase; its fixtures roll back.

For the browser walkthrough, set `MESSAGES_TEST_URL`, `MESSAGES_TEST_SUPABASE_URL`, `MESSAGES_TEST_MAIL_URL` and `MESSAGES_TEST_ANON_KEY` to local services, then run `node --experimental-strip-types tests/messages.e2e.mjs`. The test rejects hosted URLs. The history-pagination fixture uses the local `HUSKY_TEST_DB_CONTAINER` (default `supabase_db_software-team-3`) and optional `DOCKER_CONTEXT`; it changes only synthetic local message dates. `MESSAGES_TEST_SCREENSHOT_DIR` optionally saves screenshots.
