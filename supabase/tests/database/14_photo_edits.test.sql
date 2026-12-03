BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
UPDATE private.device_verification_settings SET enabled=true;
INSERT INTO auth.users(id,email) VALUES('a4444444-4444-4444-8444-444444444444','photo_a@northeastern.edu'),('b4444444-4444-4444-8444-444444444444','photo_b@northeastern.edu');
INSERT INTO private.verified_sessions(session_id,user_id,expires_at) VALUES('a4545454-4545-4545-8545-454545454545','a4444444-4444-4444-8444-444444444444',now()+interval '1 day'),('b4545454-4545-4545-8545-454545454545','b4444444-4444-4444-8444-444444444444',now()+interval '1 day');
INSERT INTO public.listings(id,seller_id,title,status,is_available) VALUES
('a4646464-4646-4646-8464-464646464646','a4444444-4444-4444-8444-444444444444','Approved photo test','approved',true),
('b4646464-4646-4646-8464-464646464646','a4444444-4444-4444-8444-444444444444','Blocked photo test','blocked',true),
('c4646464-4646-4646-8464-464646464646','a4444444-4444-4444-8444-444444444444','Sold photo test','sold',false),
('d4646464-4646-4646-8464-464646464646','a4444444-4444-4444-8444-444444444444','Unsubmitted photo test','draft',true),
('e4646464-4646-4646-8464-464646464646','a4444444-4444-4444-8444-444444444444','Approved sold test','approved',true),
('a4646464-4646-4646-8464-464646464647','a4444444-4444-4444-8444-444444444444','Pending photo test','pending',true),
('f4646464-4646-4646-8464-464646464647','a4444444-4444-4444-8444-444444444444','Unavailable photo test','approved',false);
INSERT INTO public.listing_photos(id,listing_id,photo_url,sort_order) VALUES('a4747474-4747-4747-8474-474747474747','a4646464-4646-4646-8464-464646464646','a4444444-4444-4444-8444-444444444444/a4646464-4646-4646-8464-464646464646/photo.webp',0);
SELECT set_config('request.jwt.claims','{"sub":"a4444444-4444-4444-8444-444444444444","role":"authenticated","session_id":"a4545454-4545-4545-8545-454545454545"}',true);
SET LOCAL ROLE authenticated;
-- The draft-lock and sold policies must not combine into draft-to-sold access.
SELECT throws_ok($$UPDATE public.listings SET status='sold',is_available=false WHERE id='d4646464-4646-4646-8464-464646464646'$$,'42501',NULL,'An unsubmitted draft cannot be marked sold');
SELECT is((SELECT status FROM public.listings WHERE id='d4646464-4646-4646-8464-464646464646'),'draft','Rejected sale leaves the unsubmitted draft unchanged');
SELECT throws_ok($$UPDATE public.listings SET status='pending' WHERE id='d4646464-4646-4646-8464-464646464646'$$,'42501',NULL,'Draft submission must use the RPC');
SELECT throws_ok($$UPDATE public.listings SET status='blocked' WHERE id='d4646464-4646-4646-8464-464646464646'$$,'42501',NULL,'Owners cannot choose a moderation outcome');
SELECT lives_ok($$UPDATE public.listings SET status='draft' WHERE id='d4646464-4646-4646-8464-464646464646'$$,'A draft can remain a draft');
SELECT throws_ok($$UPDATE public.listings SET is_available=false WHERE id='d4646464-4646-4646-8464-464646464646'$$,'42501',NULL,'Draft availability cannot change directly');
SELECT lives_ok($$UPDATE public.listings SET status='sold',is_available=false WHERE id='e4646464-4646-4646-8464-464646464646'$$,'An approved available listing can still be marked sold');
SELECT is((SELECT status FROM public.listings WHERE id='e4646464-4646-4646-8464-464646464646'),'sold','The legitimate sold transition persists');
SELECT ok((SELECT sold_at IS NOT NULL FROM public.listings WHERE id='e4646464-4646-4646-8464-464646464646'),'The legitimate sale records its timestamp');
SELECT is_empty($$UPDATE public.listings SET status='sold',is_available=false WHERE id='a4646464-4646-4646-8464-464646464647' RETURNING id$$,'Pending listings cannot skip review through a sale');
SELECT is_empty($$UPDATE public.listings SET status='draft' WHERE id='f4646464-4646-4646-8464-464646464647' RETURNING id$$,'Unavailable approved listings cannot reopen');
SELECT is_empty($$DELETE FROM public.listing_photos WHERE id='a4747474-4747-4747-8474-474747474747' RETURNING id$$,'Approved metadata stays locked');
SELECT lives_ok($$UPDATE public.listings SET status='draft' WHERE id='a4646464-4646-4646-8464-464646464646'$$,'Owner withdraws available approved listing');
SELECT is((SELECT status FROM public.listings WHERE id='a4646464-4646-4646-8464-464646464646'),'draft','Withdrawal creates a private draft');
SELECT throws_ok($$UPDATE public.listings SET status='sold',is_available=false WHERE id='a4646464-4646-4646-8464-464646464646'$$,'42501',NULL,'A withdrawn draft must be reviewed again before sale');
SELECT throws_ok($$UPDATE public.listings SET status='approved' WHERE id='a4646464-4646-4646-8464-464646464646'$$,'42501',NULL,'Owner cannot reactivate without review');
SELECT is_empty($$UPDATE public.listings SET status='draft' WHERE id='b4646464-4646-4646-8464-464646464646' RETURNING id$$,'Blocked listing cannot reopen');
SELECT is_empty($$UPDATE public.listings SET status='draft' WHERE id='c4646464-4646-4646-8464-464646464646' RETURNING id$$,'Sold listing cannot reopen');
SELECT lives_ok($$DELETE FROM public.listing_photos WHERE id='a4747474-4747-4747-8474-474747474747'$$,'Draft photo metadata can be removed');
SELECT is((SELECT count(*) FROM public.listing_photos WHERE id='a4747474-4747-4747-8474-474747474747'),0::bigint,'Photo metadata is removed');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b4444444-4444-4444-8444-444444444444","role":"authenticated","session_id":"b4545454-4545-4545-8545-454545454545"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.listings WHERE id='a4646464-4646-4646-8464-464646464646'),0::bigint,'Other student cannot read withdrawn listing');
SELECT is((SELECT count(*) FROM public.listings WHERE id='d4646464-4646-4646-8464-464646464646'),0::bigint,'Other students cannot see the draft after a rejected sale');
SELECT is((SELECT count(*) FROM public.listings WHERE id='e4646464-4646-4646-8464-464646464646'),1::bigint,'Other students can still view a legitimately sold listing');
SELECT is_empty($$UPDATE public.listings SET status='draft' WHERE id='a4646464-4646-4646-8464-464646464646' RETURNING id$$,'Other student cannot lock or edit draft');
RESET ROLE;
INSERT INTO storage.objects(bucket_id,name) VALUES('listing-photos','a4444444-4444-4444-8444-444444444444/f4646464-4646-4646-8464-464646464646/orphan.webp');
SELECT set_config('request.jwt.claims','{"sub":"b4444444-4444-4444-8444-444444444444","role":"authenticated","session_id":"b4545454-4545-4545-8545-454545454545"}',true);
SET LOCAL ROLE authenticated;
SET LOCAL storage.allow_delete_query='true';
SELECT is_empty($$DELETE FROM storage.objects WHERE name='a4444444-4444-4444-8444-444444444444/f4646464-4646-4646-8464-464646464646/orphan.webp' RETURNING id$$,'Other student cannot remove an orphan file');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a4444444-4444-4444-8444-444444444444","role":"authenticated","session_id":"a4545454-4545-4545-8545-454545454545"}',true);
SET LOCAL ROLE authenticated;
SET LOCAL storage.allow_delete_query='true';
SELECT lives_ok($$DELETE FROM storage.objects WHERE name='a4444444-4444-4444-8444-444444444444/f4646464-4646-4646-8464-464646464646/orphan.webp'$$,'Owner can clean up their orphan file');
SELECT is((SELECT count(*) FROM storage.objects WHERE name='a4444444-4444-4444-8444-444444444444/f4646464-4646-4646-8464-464646464646/orphan.webp'),0::bigint,'Orphan file metadata is gone');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
