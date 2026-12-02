# Moving help

`/moving` reads real student posts. The browser-only example remains at `/demo/moving`. Posts use general campus areas; exact meeting details belong in private Messages. A student's name opens their available moving posts at `/moving?owner=<user UUID>`, using public profile names and reviewed posts rather than a profile boolean.

Students save an offer or request as a private draft and submit it for review. A different moderator approves or blocks it. Submitted and approved content is locked; the owner withdraws an open post to a draft before editing and submits it again. Blocked posts cannot be reopened by their owner.

Interest notes are visible only to the student and post owner. Choosing an interested student creates a private assignment and changes the task to accepted in the same transaction. The owner or chosen student can release an active assignment. Withdrawing interest also releases it and reopens the task. The owner completes or cancels a task; finished tasks cannot be reopened. Other students cannot see who was chosen.

Moving conversations use the existing Messages inbox. The post owner and an interested student can message while the post is open; after selection, only the chosen student's conversation stays open for new messages. Withdrawal, completion, cancellation, blocking and account deletion close sending while keeping existing history. Either participant can stop messages through the existing controls.

Reports stay private to the reporter and moderators. Students can see their report status under My reports. Moderators review pending posts and reports at `/moderation/moving`. Removing a reported post blocks its public visibility. No payment processing or service guarantee is included.

## Database and review

The migration requires #60's conversation schema and Allan's proposed `private.moderators` / `public.is_moderator()` contract. It does not create moderators or apply Allan's other migrations. All new functions use security invoker. RLS and verified-device checks protect all four moving tables. Owners cannot approve their own posts, including owners who are moderators.

Creation is limited to five posts per minute; interest to five new responses per minute; reports to three per five minutes. Student IDs and creation times cannot be edited. Cancelled drafts retain their private history. Assignment and interest changes serialize on the post so a concurrent withdrawal cannot leave an accepted task without its assignment.

This migration has only run in disposable local Supabase. Review the role dependency and migration first. Shared database changes and deployment remain separate after merge and team agreement.

## Checks

The database tests cover draft visibility, locked content, review, private notes and assignments, chosen-student withdrawal, completion, conversation access, reporting, verified devices and account deletion. The browser walkthrough uses separate synthetic local owner, helper, other-student and moderator accounts. It also checks concurrent selection/withdrawal, mobile overflow and accessibility. Existing listing Messages and Offers are rerun against the extended conversation schema.

Run `node --experimental-strip-types tests/moving.e2e.mjs` from `src/frontend`, with `MOVING_TEST_URL`, `MOVING_TEST_SUPABASE_URL`, `MOVING_TEST_MAIL_URL` and `MOVING_TEST_ANON_KEY` pointing to disposable local services. Hosted URLs are rejected. `MOVING_TEST_SCREENSHOT_DIR` optionally saves full-page screenshots.
