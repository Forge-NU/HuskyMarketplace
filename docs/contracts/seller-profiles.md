# Seller profiles

`/seller/<user UUID>` reads only username, display name, bio and general campus area from `profiles`. Avatars use the existing verified-student Storage policy. Email, school year, campus metadata and student-verification records are not queried or shown. A public seller page does not claim current enrollment or independent identity verification.

Available listings are filtered by seller ID, approved status and availability, including when the seller views their own profile. Drafts, pending and blocked listings stay out of this page. Results paginate in groups of 24. Account settings and live item details link to the real seller page. Numeric sample sellers redirect to `/demo/seller`.

No migration is needed. The existing profile-column migration and verified-device policies provide the read contract. `seller.e2e.mjs` checks two local accounts, avatar access, private-field exclusion, a private draft, links, failures/retry and mobile layout. It accepts local URLs only. Use the same local environment variables as `saved.e2e.mjs`, with the `SELLER_TEST_` prefix.
