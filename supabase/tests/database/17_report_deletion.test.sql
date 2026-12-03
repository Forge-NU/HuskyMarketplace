BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
UPDATE private.device_verification_settings SET enabled=true;
INSERT INTO auth.users(id,email) VALUES
('a6262626-6262-4262-8262-626262626262','delete_owner@northeastern.edu'),
('b6262626-6262-4262-8262-626262626262','delete_reporter@northeastern.edu'),
('c6262626-6262-4262-8262-626262626262','delete_other@northeastern.edu'),
('d6262626-6262-4262-8262-626262626262','delete_moderator@northeastern.edu');
INSERT INTO private.moderators(user_id) VALUES('d6262626-6262-4262-8262-626262626262');
INSERT INTO private.verified_sessions(session_id,user_id,expires_at)
SELECT id,id,now()+interval '1 day' FROM auth.users WHERE id IN
('a6262626-6262-4262-8262-626262626262','b6262626-6262-4262-8262-626262626262','c6262626-6262-4262-8262-626262626262','d6262626-6262-4262-8262-626262626262');
INSERT INTO public.listings(id,seller_id,title,status,is_available) VALUES
('a6363636-6363-4363-8363-636363636363','a6262626-6262-4262-8262-626262626262','Reported listing','approved',true),
('b6363636-6363-4363-8363-636363636363','a6262626-6262-4262-8262-626262626262','Removal listing','approved',true),
('c6363636-6363-4363-8363-636363636363','a6262626-6262-4262-8262-626262626262','Ordinary draft','draft',true);
INSERT INTO public.listing_photos(listing_id,photo_url,sort_order) VALUES
('a6363636-6363-4363-8363-636363636363','a6262626-6262-4262-8262-626262626262/a6363636-6363-4363-8363-636363636363/photo.webp',0);
SELECT set_config('request.jwt.claims','{"sub":"b6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"b6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.reports(id,reporter_id,listing_id,reason) VALUES
('a6464646-6464-4464-8464-646464646464','b6262626-6262-4262-8262-626262626262','a6363636-6363-4363-8363-636363636363','Keep this report'),
('b6464646-6464-4464-8464-646464646464','b6262626-6262-4262-8262-626262626262','b6363636-6363-4363-8363-636363636363','Remove this listing');
SELECT throws_ok($$UPDATE public.reports SET listing_id=NULL WHERE id='a6464646-6464-4464-8464-646464646464'$$,'42501',NULL,'A reporter cannot clear the listing reference');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"c6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"c6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.reports(id,reporter_id,listing_id,reason) VALUES
('c6464646-6464-4464-8464-646464646464','c6262626-6262-4262-8262-626262626262','a6363636-6363-4363-8363-636363636363','Second student report');
SELECT throws_ok($$SELECT public.delete_listing('a6363636-6363-4363-8363-636363636363')$$,'P0001','Listing belongs to another user','Another student cannot delete a reported listing');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"a6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.reports),0::bigint,'The seller still cannot read the private reports');
SELECT throws_ok($$SELECT public.delete_listing('a6363636-6363-4363-8363-636363636363')$$,'55000',NULL,'Open reports prevent deletion of an approved listing');
SELECT is((SELECT count(*) FROM public.listing_photos WHERE listing_id='a6363636-6363-4363-8363-636363636363'),1::bigint,'A rejected deletion keeps the photo rows');
UPDATE public.listings SET status='sold',is_available=false WHERE id='a6363636-6363-4363-8363-636363636363';
SELECT throws_ok($$SELECT public.delete_listing('a6363636-6363-4363-8363-636363636363')$$,'55000',NULL,'Sold status does not bypass an open report');
SELECT is(public.delete_listing('c6363636-6363-4363-8363-636363636363'),true,'An unreported draft can still be deleted');
SELECT is(public.delete_listing('c6363636-6363-4363-8363-636363636363'),true,'A deletion retry is still safe');
RESET ROLE;
SELECT is((SELECT count(*) FROM public.reports WHERE listing_id='a6363636-6363-4363-8363-636363636363'),2::bigint,'Both reports survive the rejected deletions');
SELECT set_config('request.jwt.claims','{"sub":"d6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"d6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
SELECT is(public.resolve_listing_report('a6464646-6464-4464-8464-646464646464','dismiss'),true,'A moderator can dismiss the first report');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"a6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.delete_listing('a6363636-6363-4363-8363-636363636363')$$,'55000',NULL,'Every open report must be resolved before deletion');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"d6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"d6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
SELECT is(public.resolve_listing_report('c6464646-6464-4464-8464-646464646464','dismiss'),true,'A moderator can dismiss the remaining report');
SELECT is(public.resolve_listing_report('b6464646-6464-4464-8464-646464646464','remove'),true,'A moderator can still block a reported listing');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"a6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
SELECT is(public.delete_listing('a6363636-6363-4363-8363-636363636363'),true,'The owner can delete after every report is dismissed');
SELECT throws_ok($$SELECT public.delete_listing('b6363636-6363-4363-8363-636363636363')$$,'P0001','Blocked listings cannot be deleted','A moderation removal still prevents owner deletion');
RESET ROLE;
SELECT is((SELECT count(*) FROM public.reports WHERE id IN('a6464646-6464-4464-8464-646464646464','c6464646-6464-4464-8464-646464646464') AND listing_id IS NULL AND status='dismissed'),2::bigint,'Deleting a resolved listing preserves its report history');
SELECT is((SELECT count(*) FROM public.listing_report_decisions WHERE report_id IN('a6464646-6464-4464-8464-646464646464','c6464646-6464-4464-8464-646464646464')),2::bigint,'Deleting a resolved listing preserves moderator audit records');
SELECT set_config('request.jwt.claims','{"sub":"b6262626-6262-4262-8262-626262626262","role":"authenticated","session_id":"b6262626-6262-4262-8262-626262626262"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT reason FROM public.reports WHERE id='a6464646-6464-4464-8464-646464646464'),'Keep this report','The reporter can still read their original report');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
