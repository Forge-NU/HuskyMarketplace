BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
('a2222222-2222-4222-8222-222222222222','offer_a@northeastern.edu'),
('b2222222-2222-4222-8222-222222222222','offer_b@northeastern.edu'),
('c2222222-2222-4222-8222-222222222222','offer_c@northeastern.edu'),
('d2222222-2222-4222-8222-222222222222','offer_d@northeastern.edu');
UPDATE private.device_verification_settings SET enabled=true;
INSERT INTO private.verified_sessions(session_id,user_id,expires_at) VALUES
('a2323232-2323-4323-8323-232323232323','a2222222-2222-4222-8222-222222222222',now()+interval '1 day'),
('b2323232-2323-4323-8323-232323232323','b2222222-2222-4222-8222-222222222222',now()+interval '1 day'),
('c2323232-2323-4323-8323-232323232323','c2222222-2222-4222-8222-222222222222',now()+interval '1 day'),
('d2323232-2323-4323-8323-232323232323','d2222222-2222-4222-8222-222222222222',now()+interval '1 day');
INSERT INTO public.listings(id,seller_id,title,price,status,is_available) VALUES
('a2424242-2424-4424-8424-242424242424','b2222222-2222-4222-8222-222222222222','Offer fixture',40,'approved',true),
('b2424242-2424-4424-8424-242424242424','b2222222-2222-4222-8222-222222222222','Free offer fixture',0,'approved',true),
('c2424242-2424-4424-8424-242424242424','b2222222-2222-4222-8222-222222222222','Private offer fixture',40,'draft',true);
SELECT ok(NOT has_column_privilege('authenticated','public.offers','state','INSERT'),'Cannot insert an accepted offer');
SELECT ok(NOT has_column_privilege('authenticated','public.offers','version','UPDATE'),'Versions are server controlled');
SELECT ok(NOT has_table_privilege('anon','public.offers','SELECT'),'Signed out cannot read offers');
SELECT ok(NOT has_table_privilege('authenticated','public.offer_events','UPDATE'),'History cannot be edited');
SELECT set_config('request.jwt.claims','{"sub":"a2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"a2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO public.offers(id,listing_id,buyer_id,seller_id,proposed_by,amount,note) VALUES ('a2525252-2525-4525-8525-252525252525','a2424242-2424-4424-8424-242424242424','a2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','a2222222-2222-4222-8222-222222222222',25,'Pickup tomorrow')$$,'Buyer creates offer');
SELECT is((SELECT count(*) FROM public.offer_events WHERE offer_id='a2525252-2525-4525-8525-252525252525'),1::bigint,'Initial proposal records history');
SELECT throws_ok($$UPDATE public.offers SET state='accepted' WHERE id='a2525252-2525-4525-8525-252525252525'$$,'42501',NULL,'Buyer cannot accept own proposal');
SELECT throws_ok($$UPDATE public.offers SET state='countered',amount=30 WHERE id='a2525252-2525-4525-8525-252525252525'$$,'42501',NULL,'Buyer cannot counter own proposal');
SELECT throws_ok($$INSERT INTO public.offers(listing_id,buyer_id,seller_id,proposed_by,amount) VALUES ('a2424242-2424-4424-8424-242424242424','a2222222-2222-4222-8222-222222222222','c2222222-2222-4222-8222-222222222222','a2222222-2222-4222-8222-222222222222',20)$$,'42501',NULL,'Cannot spoof listing seller');
SELECT throws_ok($$INSERT INTO public.offers(listing_id,buyer_id,seller_id,proposed_by,amount) VALUES ('b2424242-2424-4424-8424-242424242424','a2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','a2222222-2222-4222-8222-222222222222',20)$$,'42501',NULL,'Free listings do not accept paid offers');
SELECT throws_ok($$INSERT INTO public.offers(listing_id,buyer_id,seller_id,proposed_by,amount) VALUES ('c2424242-2424-4424-8424-242424242424','a2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','a2222222-2222-4222-8222-222222222222',20)$$,'42501',NULL,'Private drafts cannot receive offers');
SELECT throws_ok($$INSERT INTO public.offer_events(offer_id,version,actor_id,state,amount,note) VALUES ('a2525252-2525-4525-8525-252525252525',2,'a2222222-2222-4222-8222-222222222222','accepted',1,'Forgery')$$,'42501',NULL,'Cannot forge offer history');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"c2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"c2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.offers),0::bigint,'Third account cannot read offers');
SELECT is((SELECT count(*) FROM public.offer_events),0::bigint,'Third account cannot read history');
UPDATE public.offers SET state='accepted' WHERE id='a2525252-2525-4525-8525-252525252525';
RESET ROLE;
SELECT is((SELECT state FROM public.offers WHERE id='a2525252-2525-4525-8525-252525252525'),'pending','Third account cannot respond');
SELECT set_config('request.jwt.claims','{"sub":"b2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"b2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$UPDATE public.offers SET state='countered',amount=30,proposed_by=NULL WHERE id='a2525252-2525-4525-8525-252525252525'$$,'42501',NULL,'Counter cannot erase its proposer');
SELECT lives_ok($$UPDATE public.offers SET state='countered',amount=30,proposed_by='b2222222-2222-4222-8222-222222222222',note='After class' WHERE id='a2525252-2525-4525-8525-252525252525' AND version=1$$,'Seller counters proposal');
SELECT is((SELECT version FROM public.offers WHERE id='a2525252-2525-4525-8525-252525252525'),2,'Counter increments version');
SELECT throws_ok($$UPDATE public.offers SET state='accepted' WHERE id='a2525252-2525-4525-8525-252525252525'$$,'42501',NULL,'Seller cannot accept own counter');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"a2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
UPDATE public.offers SET state='accepted' WHERE id='a2525252-2525-4525-8525-252525252525' AND version=1;
SELECT is((SELECT version FROM public.offers WHERE id='a2525252-2525-4525-8525-252525252525'),2,'Stale version cannot overwrite counter');
SELECT lives_ok($$UPDATE public.offers SET state='accepted' WHERE id='a2525252-2525-4525-8525-252525252525' AND version=2$$,'Buyer accepts current counter');
SELECT is((SELECT count(*) FROM public.offer_events WHERE offer_id='a2525252-2525-4525-8525-252525252525'),3::bigint,'Counter and acceptance preserve proposal history');
SELECT is((SELECT status FROM public.listings WHERE id='a2424242-2424-4424-8424-242424242424'),'approved','Agreement does not mark sold before handoff');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"d2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"d2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.offers(id,listing_id,buyer_id,seller_id,proposed_by,amount) VALUES ('b2525252-2525-4525-8525-252525252525','a2424242-2424-4424-8424-242424242424','d2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','d2222222-2222-4222-8222-222222222222',35);
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"b2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$UPDATE public.offers SET state='accepted' WHERE id='b2525252-2525-4525-8525-252525252525'$$,'23505',NULL,'Only one offer can be accepted per listing');
SELECT lives_ok($$UPDATE public.offers SET state='withdrawn' WHERE id='a2525252-2525-4525-8525-252525252525'$$,'Either party can cancel an agreement');
SELECT lives_ok($$UPDATE public.offers SET state='accepted' WHERE id='b2525252-2525-4525-8525-252525252525'$$,'Another offer may be accepted after cancellation');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"f2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.offers),0::bigint,'Unverified device cannot read offers');
SELECT is((SELECT count(*) FROM public.offer_events),0::bigint,'Unverified device cannot read history');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"b2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) VALUES ('a2424242-2424-4424-8424-242424242424','a2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222')$$,'Seller may contact a real offer buyer');
SELECT throws_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) VALUES ('a2424242-2424-4424-8424-242424242424','c2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222')$$,'42501',NULL,'Seller cannot start an unsolicited conversation with a non-buyer');
RESET ROLE;
SELECT lives_ok($$DELETE FROM auth.users WHERE id='d2222222-2222-4222-8222-222222222222'$$,'Deleting an account preserves negotiation records without trigger errors');
SELECT is((SELECT buyer_id FROM public.offers WHERE id='b2525252-2525-4525-8525-252525252525'),NULL::uuid,'Deleted account reference is cleared');
SELECT lives_ok($$DELETE FROM public.listings WHERE id='a2424242-2424-4424-8424-242424242424'$$,'Deleting listing preserves offer history');
SELECT is((SELECT listing_id FROM public.offers WHERE id='b2525252-2525-4525-8525-252525252525'),NULL::uuid,'Deleted listing link is cleared');
INSERT INTO public.listings(seller_id,title,price,status,is_available) SELECT 'b2222222-2222-4222-8222-222222222222','Local rate offer fixture '||n,50,'approved',true FROM generate_series(1,5) n;
SELECT set_config('request.jwt.claims','{"sub":"a2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"a2323232-2323-4323-8323-232323232323"}',true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO public.offers(listing_id,buyer_id,seller_id,proposed_by,amount) SELECT id,'a2222222-2222-4222-8222-222222222222',seller_id,'a2222222-2222-4222-8222-222222222222',20 FROM public.listings WHERE title LIKE 'Local rate offer fixture %' ORDER BY id LIMIT 4$$,'Five total proposals in a minute are allowed');
SELECT throws_ok($$INSERT INTO public.offers(listing_id,buyer_id,seller_id,proposed_by,amount) SELECT id,'a2222222-2222-4222-8222-222222222222',seller_id,'a2222222-2222-4222-8222-222222222222',20 FROM public.listings WHERE title LIKE 'Local rate offer fixture %' ORDER BY id OFFSET 4 LIMIT 1$$,'P0001',NULL,'Sixth proposal in a minute is rejected');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
