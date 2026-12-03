# Marketplace integration checks

Latest local checks include the messaging, offers, moving help, seller profile, listing reports, photo editing and message review branches combined.

## Changes from this pass

- Each page has one keyboard skip target on its main content.
- Missing Browse count metadata shows an error with Retry instead of an empty result.
- Home links to live moving help and no longer describes connected features as browser demos. Dedicated demo routes keep their sample-data labels.
- Report tests target their own records. Database tests allow sold detail history and scope assertions to their fixtures.
- Owner status updates check the old and new state together. Unsubmitted and withdrawn drafts cannot become sold; approved sales, withdrawals, RPC submission and moderator removal remain covered. The combined run includes Jayden’s dashboard-policy cleanup from #62.

## Results

- 155 unit tests.
- 18 pgTAP files, 395 assertions against disposable local Supabase rebuilt from the checked-in migrations.
- 196 local walkthrough checks: profiles 8, auth 40, Saved 20, listings 19, photo editing 8, seller profiles 9, listing reports 9, messages 18, offers 11, moving help 10, message review 5, navigation/accessibility 29 and search 10.
- A deterministic two-session concurrency check rejects choosing a helper who withdrew while selection waited for the post lock.
- Production build, Next route types, TypeScript and full frontend lint passed without warnings.

The search walkthrough covers the real search vector, combined filters, free items, sorting, Back/refresh, invalid ranges, empty results, failed count metadata, Retry and pagination. Navigation checks cover 28 live and demo routes. Browser checks used Chromium, including mobile viewports and automated accessibility scans.

## Before release

These checks used local accounts and local Storage only. New migrations have not been applied to shared Supabase, and the feature branches have not been deployed. A separate local rehearsal now installs the checked-in schema from empty and reruns it through CLI reset. This does not migrate a populated hosted database.

Review the feature migrations and Allan’s unchanged moderator-role prerequisite before rollout. The local security advisor is clean after the version-helper search-path fix. Hosted multi-account checks, the deferred private auth checks, physical-device testing and a manual screen-reader pass remain. The email delivery delay is still external to the remembered-device flow. Full AI moderation and its hosting remain separate backend work. Open-report deletion protection remains a blocker under #62.

## Release-readiness follow-up

The first clean install correctly stopped at the missing moderator prerequisite. Its unchanged migration is now isolated in prerequisite PR #69, without memberships or the AI worker. Device-check tests enable enforcement inside their rolled-back transaction instead of depending on earlier test state.

The Marketplace checks workflow runs on pull requests, pushes to main and manual runs. Duplicate push/PR runs are avoided. It uses only local services, a read-only GitHub token and no deployment credentials. Local fixtures use configurable Docker names rather than a developer’s machine. The runner’s tests reject hosted database and mailbox origins before a build starts.

Full frontend lint passes without warnings. The older demo-card subscription now uses React’s external-store hook; its fonts, colors and save behavior are preserved. Current Figma screens and review-only feature screens are documented in the frontend QA handoff.

CI also exposed an assignment race: an INSERT waiting for the post lock could use its earlier RLS snapshot after a helper withdrew. The follow-up trigger rechecks the post and interest after taking the lock. A local two-session test reproduces that ordering and verifies no assignment remains. The new migration is review-only and has not been applied to shared Supabase.

The walkthrough runner also refuses an occupied app port before building, so it cannot silently run against an existing local app.
