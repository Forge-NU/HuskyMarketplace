# Marketplace integration checks

Checked locally on December 1, 2026 with the messaging, offers, moving help, seller profile, listing reports, photo editing and message review branches combined.

## Changes from this pass

- Each page has one keyboard skip target on its main content.
- Missing Browse count metadata shows an error with Retry instead of an empty result.
- Home links to live moving help and no longer describes connected features as browser demos. Dedicated demo routes keep their sample-data labels.
- Report tests target their own records. Database tests allow sold detail history and scope assertions to their fixtures.

## Results

- 152 unit tests.
- 17 pgTAP files, 372 assertions against disposable local Supabase.
- 196 local walkthrough checks: profiles 8, auth 40, Saved 20, listings 19, photo editing 8, seller profiles 9, listing reports 9, messages 18, offers 11, moving help 10, message review 5, navigation/accessibility 29 and search 10.
- Production build, Next route types, TypeScript and changed-file lint passed.

The search walkthrough covers the real search vector, combined filters, free items, sorting, Back/refresh, invalid ranges, empty results, failed count metadata, Retry and pagination. Navigation checks cover 28 live and demo routes. Browser checks used Chromium, including mobile viewports and automated accessibility scans.

## Before release

These checks used local accounts and local Storage only. New migrations have not been applied to shared Supabase, and the feature branches have not been deployed. This was a combined-schema test, not a clean production migration rehearsal.

Review the feature migrations and the moderator-role dependency before rollout. Hosted multi-account checks, the deferred private auth checks, physical-device testing and a manual screen-reader pass remain. The email delivery delay is still external to the remembered-device flow. Full AI moderation and its hosting remain separate backend work.
