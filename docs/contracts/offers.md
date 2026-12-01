# Listing offers

`/offers` stores proposals and counteroffers in Supabase. It depends on the listing-linked conversations in #60. Demo offers remain at `/demo/messages`.

A buyer can propose a positive amount on another student's approved, available, non-free listing. Only the recipient of the latest proposal can accept, decline or counter it. The proposer can withdraw. Either participant can cancel an accepted agreement. Closed proposals cannot be edited; each transition increments a server-controlled version and records append-only history. Stale responses cannot overwrite a newer counteroffer.

There is one active proposal per buyer/listing pair and at most one accepted offer per listing. Acceptance agrees a price but does not take payment, mark sold or guarantee a reservation. The seller marks sold after handoff through #22. Cancelling the agreement allows another offer to be accepted.

Both participants can read their negotiation and history; other accounts cannot. Verified-device checks apply. New offers are limited to five per minute, and responses to twenty per minute per student. The database serializes these checks. Deleted accounts/listings clear references and close new negotiations while keeping history. Foreign-key cleanup keeps the existing event version.

History inserts are granted only for the fields the trigger records. Their RLS check requires the exact current offer version, actor, state, amount and note, and the offer/version key is unique. History events must match the recorded transition; they cannot be edited or deleted. All new functions use security invoker.

Either participant can open the listing-linked conversation. Sellers can start one only with a buyer who actually made an offer on that listing; they cannot use this policy to contact arbitrary students.

## Verification and rollout

The migration has only run in disposable local Supabase. Merge/apply #60 first, then review this migration, apply it through the CLI after merge and team agreement, deploy and repeat the two-account hosted walkthrough. No shared changes were made.

36 rolled-back database checks cover spoofing, self-acceptance, counteroffers, stale versions, private history, accepted-offer uniqueness, conversation access, rate limits, devices and foreign-key cleanup. The browser walkthrough covers real local buyer/seller negotiations, retries, history, cancellation, messaging, long notes, mobile layout and accessibility.

Set `OFFERS_TEST_URL`, `OFFERS_TEST_SUPABASE_URL`, `OFFERS_TEST_MAIL_URL` and `OFFERS_TEST_ANON_KEY` to local services, then run `node --experimental-strip-types tests/offers.e2e.mjs`. The test rejects hosted URLs. `OFFERS_TEST_SCREENSHOT_DIR` optionally saves full-page images.
