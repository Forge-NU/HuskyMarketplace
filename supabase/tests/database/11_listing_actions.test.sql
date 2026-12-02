BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
('a1212121-1212-4212-8212-121212121212','actions_a@northeastern.edu'),
('b1212121-1212-4212-8212-121212121212','actions_b@northeastern.edu'),
('c1212121-1212-4212-8212-121212121212','actions_c@northeastern.edu'),
('d1212121-1212-4212-8212-121212121212','actions_mod@northeastern.edu');
INSERT INTO private.moderators(user_id) VALUES('d1212121-1212-4212-8212-121212121212');
UPDATE private.device_verification_settings SET enabled=true;
INSERT INTO private.verified_sessions(session_id,user_id,expires_at) VALUES
('a1313131-1313-4313-8313-131313131313','a1212121-1212-4212-8212-121212121212',now()+interval '1 day'),
('b1313131-1313-4313-8313-131313131313','b1212121-1212-4212-8212-121212121212',now()+interval '1 day'),
('c1313131-1313-4313-8313-131313131313','c1212121-1212-4212-8212-121212121212',now()+interval '1 day'),
('d1313131-1313-4313-8313-131313131313','d1212121-1212-4212-8212-121212121212',now()+interval '1 day');
INSERT INTO public.listings(id,seller_id,title,status,is_available) VALUES
('a1414141-1414-4414-8414-141414141414','a1212121-1212-4212-8212-121212121212','Action listing one','approved',true),
('b1414141-1414-4414-8414-141414141414','a1212121-1212-4212-8212-121212121212','Action private draft','draft',true),
('c1414141-1414-4414-8414-141414141414','a1212121-1212-4212-8212-121212121212','Action listing three','approved',true),
('d1414141-1414-4414-8414-141414141414','b1212121-1212-4212-8212-121212121212','Action own listing','approved',true);
SELECT ok(NOT has_column_privilege('authenticated','public.listings','sold_at','UPDATE'),'Students cannot set sold timestamps');
SELECT ok(NOT has_column_privilege('authenticated','public.reports','status','INSERT'),'Students cannot create a resolved report');
SELECT ok(NOT has_table_privilege('anon','public.reports','SELECT'),'Anonymous reports are private');
SELECT ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.resolve_listing_report(uuid,text)'::regprocedure),'Moderation RPC enforces RLS as the caller');
SELECT set_config('request.jwt.claims','{"sub":"b1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"b1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
UPDATE public.listings SET status='sold',is_available=false WHERE id='a1414141-1414-4414-8414-141414141414';
SELECT is((SELECT status FROM public.listings WHERE id='a1414141-1414-4414-8414-141414141414'),'approved','Another buyer cannot mark the listing sold');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"a1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$UPDATE public.listings SET status='sold',is_available=false WHERE id='a1414141-1414-4414-8414-141414141414'$$,'Owner marks approved listing sold');
SELECT is((SELECT status FROM public.listings WHERE id='a1414141-1414-4414-8414-141414141414'),'sold','Sold transition persists');
SELECT ok((SELECT sold_at IS NOT NULL FROM public.listings WHERE id='a1414141-1414-4414-8414-141414141414'),'Database records sold time');
DO $block$ BEGIN UPDATE public.listings SET status='approved' WHERE id='b1414141-1414-4414-8414-141414141414'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $block$;
SELECT is((SELECT status FROM public.listings WHERE id='b1414141-1414-4414-8414-141414141414'),'draft','Direct update cannot approve a draft');
UPDATE public.listings SET status='approved',is_available=true WHERE id='a1414141-1414-4414-8414-141414141414';
SELECT is((SELECT status FROM public.listings WHERE id='a1414141-1414-4414-8414-141414141414'),'sold','Owner cannot reactivate sold listing');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"b1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.listings WHERE id='a1414141-1414-4414-8414-141414141414'),1::bigint,'Other students can view sold item history');
SELECT lives_ok($$INSERT INTO public.reports(id,reporter_id,listing_id,reason) VALUES ('a1515151-1515-4515-8515-151515151515','b1212121-1212-4212-8212-121212121212','a1414141-1414-4414-8414-141414141414','Misleading listing')$$,'Student reports sold listing');
SELECT throws_ok($$INSERT INTO public.reports(reporter_id,listing_id,reason) VALUES ('b1212121-1212-4212-8212-121212121212','a1414141-1414-4414-8414-141414141414','Spam')$$,'23505',NULL,'Duplicate open report rejected');
SELECT throws_ok($$INSERT INTO public.reports(reporter_id,listing_id,reason) VALUES ('a1212121-1212-4212-8212-121212121212','a1414141-1414-4414-8414-141414141414','Spoofed reporter')$$,'42501',NULL,'Cannot submit as another reporter');
SELECT throws_ok($$INSERT INTO public.reports(reporter_id,listing_id,reason) VALUES ('b1212121-1212-4212-8212-121212121212','b1414141-1414-4414-8414-141414141414','Private draft')$$,'42501',NULL,'Cannot report an inaccessible draft');
SELECT throws_ok($$INSERT INTO public.reports(reporter_id,listing_id,reason) VALUES ('b1212121-1212-4212-8212-121212121212','d1414141-1414-4414-8414-141414141414','Own listing')$$,'42501',NULL,'Cannot report own listing');
SELECT throws_ok($$SELECT public.resolve_listing_report('a1515151-1515-4515-8515-151515151515','remove')$$,'42501',NULL,'Ordinary student cannot moderate');
UPDATE public.reports SET status='dismissed';
SELECT is((SELECT status FROM public.reports WHERE id='a1515151-1515-4515-8515-151515151515'),'open','Reporter cannot dismiss own report');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"a1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.reports),0::bigint,'Seller cannot read buyer reports');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"c1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"c1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.reports),0::bigint,'Third student cannot read others reports');
INSERT INTO public.reports(id,reporter_id,listing_id,reason) VALUES ('b1515151-1515-4515-8515-151515151515','c1212121-1212-4212-8212-121212121212','c1414141-1414-4414-8414-141414141414','Prohibited item');
SELECT lives_ok($$INSERT INTO public.reports(id,reporter_id,listing_id,reason) VALUES('e1515151-1515-4515-8515-151515151515','c1212121-1212-4212-8212-121212121212','a1414141-1414-4414-8414-141414141414','Another student report')$$,'Different students can report the same listing without exposing references');
RESET ROLE;
INSERT INTO private.moderators(user_id) VALUES('a1212121-1212-4212-8212-121212121212'),('b1212121-1212-4212-8212-121212121212');
SELECT set_config('request.jwt.claims','{"sub":"a1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"a1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT is(public.resolve_listing_report('a1515151-1515-4515-8515-151515151515','dismiss'),false,'Moderator cannot dismiss a report about their own listing');
SELECT throws_ok($$INSERT INTO public.reported_listings(listing_id) VALUES('b1414141-1414-4414-8414-141414141414')$$,'42501',NULL,'Student cannot create an inspection reference without a report');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"b1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT is(public.resolve_listing_report('a1515151-1515-4515-8515-151515151515','dismiss'),false,'Moderator cannot review a report they submitted');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"d1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"d1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.listings WHERE id='b1414141-1414-4414-8414-141414141414'),0::bigint,'Moderator cannot inspect an unrelated private draft');
SELECT is((SELECT count(*) FROM public.reports WHERE id IN ('a1515151-1515-4515-8515-151515151515','b1515151-1515-4515-8515-151515151515')),2::bigint,'Moderator can review both reports');
SELECT is(public.resolve_listing_report('a1515151-1515-4515-8515-151515151515','dismiss'),true,'Moderator dismisses report');
SELECT is((SELECT status FROM public.listings WHERE id='a1414141-1414-4414-8414-141414141414'),'sold','Dismissal leaves listing unchanged');
SELECT is(public.resolve_listing_report('b1515151-1515-4515-8515-151515151515','remove'),true,'Moderator removes reported listing');
SELECT is((SELECT status FROM public.listings WHERE id='c1414141-1414-4414-8414-141414141414'),'blocked','Removal blocks listing');
SELECT is(public.resolve_listing_report('b1515151-1515-4515-8515-151515151515','remove'),false,'Repeated moderation returns changed state');
SELECT throws_ok($$SELECT public.resolve_listing_report('a1515151-1515-4515-8515-151515151515','allow')$$,'22023',NULL,'Report resolution cannot approve content');
SELECT lives_ok($$UPDATE public.reports SET status='dismissed' WHERE id='e1515151-1515-4515-8515-151515151515'$$,'Direct moderator review still records a decision');
RESET ROLE;
SELECT is((SELECT count(*) FROM public.listing_report_decisions WHERE report_id IN ('a1515151-1515-4515-8515-151515151515','b1515151-1515-4515-8515-151515151515')),2::bigint,'Decisions are audited');
SELECT is((SELECT count(*) FROM public.listing_report_decisions WHERE report_id='e1515151-1515-4515-8515-151515151515' AND moderator_id='d1212121-1212-4212-8212-121212121212' AND action='dismiss'),1::bigint,'Decision trigger records the actual reviewer for direct status updates');
SELECT set_config('request.jwt.claims','{"sub":"d1212121-1212-4212-8212-121212121212","role":"authenticated","session_id":"e1313131-1313-4313-8313-131313131313"}',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.resolve_listing_report('a1515151-1515-4515-8515-151515151515','remove')$$,'42501',NULL,'Unverified moderator device denied');
SELECT is((SELECT count(*) FROM public.reports),0::bigint,'Unverified device cannot read reports');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
