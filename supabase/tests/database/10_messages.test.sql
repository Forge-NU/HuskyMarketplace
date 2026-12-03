-- Disposable local fixtures; all changes roll back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
INSERT INTO auth.users (id,email) VALUES
 ('a7777777-7777-4777-8777-777777777777','chat_a@northeastern.edu'),
 ('b7777777-7777-4777-8777-777777777777','chat_b@northeastern.edu'),
 ('c7777777-7777-4777-8777-777777777777','chat_c@northeastern.edu');
INSERT INTO public.listings(id,seller_id,title,status,is_available) VALUES
 ('d7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777','Local message fixture','approved',true),
 ('e7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777','Private fixture','draft',true);
UPDATE private.device_verification_settings SET enabled = true;
INSERT INTO private.verified_sessions(session_id,user_id,expires_at) VALUES
 ('a8888888-8888-4888-8888-888888888888','a7777777-7777-4777-8777-777777777777',now()+interval '1 day'),
 ('b8888888-8888-4888-8888-888888888888','b7777777-7777-4777-8777-777777777777',now()+interval '1 day'),
 ('c8888888-8888-4888-8888-888888888888','c7777777-7777-4777-8777-777777777777',now()+interval '1 day');
SELECT ok(NOT has_table_privilege('authenticated','public.conversations','TRUNCATE'),'No student truncate grant');
SELECT ok(NOT has_table_privilege('anon','public.messages','SELECT'),'No signed-out message read grant');
SELECT ok(NOT has_column_privilege('authenticated','public.messages','content','UPDATE'),'Messages cannot be edited');
SELECT ok(NOT has_column_privilege('authenticated','public.messages','created_at','INSERT'),'Client cannot set send time');
SELECT ok(NOT has_table_privilege('authenticated','public.conversation_participants','INSERT'),'Clients cannot add arbitrary participants');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.message_inbox()$$,'42501',NULL,'Signed out cannot list inbox');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"a8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO public.conversations(id,listing_id,buyer_id,seller_id) VALUES ('f7777777-7777-4777-8777-777777777777','d7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777')$$,'Buyer can contact actual seller');
SELECT throws_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) VALUES ('d7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','c7777777-7777-4777-8777-777777777777')$$,'42501',NULL,'Cannot spoof listing seller');
SELECT throws_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) VALUES ('d7777777-7777-4777-8777-777777777777','c7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777')$$,'42501',NULL,'Cannot start as another buyer');
SELECT throws_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) VALUES ('e7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777')$$,'42501',NULL,'Cannot contact a draft listing');
SELECT throws_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) VALUES ('d7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777')$$,'23505',NULL,'One conversation per listing and buyer');
SELECT lives_ok($$INSERT INTO public.messages(id,conversation_id,sender_id,content) VALUES ('a9999999-9999-4999-8999-999999999999','f7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','  Hello  ')$$,'Buyer can send');
SELECT is((SELECT content FROM public.messages WHERE id='a9999999-9999-4999-8999-999999999999'),'Hello','Message is trimmed');
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777','Spoof')$$,'42501',NULL,'Cannot impersonate sender');
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','   ')$$,'42501',NULL,'Blank message is rejected');
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777',repeat('a',1001))$$,'42501',NULL,'Oversized message is rejected');
SELECT is((SELECT count(*) FROM public.message_inbox() WHERE id='f7777777-7777-4777-8777-777777777777'),1::bigint,'Inbox includes buyer conversation');
UPDATE public.messages SET is_read=true WHERE id='a9999999-9999-4999-8999-999999999999';
SELECT is((SELECT is_read FROM public.messages WHERE id='a9999999-9999-4999-8999-999999999999'),false,'Sender cannot fabricate read receipt');
SELECT throws_ok($$UPDATE public.conversations SET seller_blocked=true WHERE id='f7777777-7777-4777-8777-777777777777'$$,'42501',NULL,'Buyer cannot change seller preference');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"c7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"c8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.conversations WHERE id='f7777777-7777-4777-8777-777777777777'),0::bigint,'Third account cannot read conversation');
SELECT is((SELECT count(*) FROM public.messages WHERE conversation_id='f7777777-7777-4777-8777-777777777777'),0::bigint,'Third account cannot read history');
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','c7777777-7777-4777-8777-777777777777','Intrusion')$$,'42501',NULL,'Third account cannot send');
SELECT throws_ok($$INSERT INTO public.message_reports(message_id,reporter_id,reason) VALUES ('a9999999-9999-4999-8999-999999999999','c7777777-7777-4777-8777-777777777777','Unknown message')$$,'42501',NULL,'Third account cannot report unknown messages');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"b8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT unread FROM public.message_inbox() WHERE id='f7777777-7777-4777-8777-777777777777'),1::bigint,'Seller has an unread incoming message');
SELECT lives_ok($$UPDATE public.messages SET is_read=true WHERE id='a9999999-9999-4999-8999-999999999999'$$,'Recipient can mark received message read');
SELECT is((SELECT unread FROM public.message_inbox() WHERE id='f7777777-7777-4777-8777-777777777777'),0::bigint,'Read receipt clears unread count');
SELECT throws_ok($$UPDATE public.messages SET is_read=false WHERE id='a9999999-9999-4999-8999-999999999999'$$,'42501',NULL,'Cannot reverse read receipt');
SELECT lives_ok($$INSERT INTO public.message_reports(message_id,reporter_id,reason) VALUES ('a9999999-9999-4999-8999-999999999999','b7777777-7777-4777-8777-777777777777','Local report fixture')$$,'Recipient can report incoming message');
UPDATE public.conversations SET seller_blocked=true WHERE id='f7777777-7777-4777-8777-777777777777';
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777','Blocked')$$,'42501',NULL,'Blocked conversation prevents sends');
SELECT is((SELECT count(*) FROM public.messages WHERE id='a9999999-9999-4999-8999-999999999999'),1::bigint,'Blocking preserves history');
UPDATE public.conversations SET seller_blocked=false WHERE id='f7777777-7777-4777-8777-777777777777';
SELECT lives_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777','Reply')$$,'Seller can reply after unblocking');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"a8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.message_reports),0::bigint,'Reported person cannot read another student report');
INSERT INTO public.messages(conversation_id,sender_id,content) SELECT 'f7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','Rate fixture' FROM generate_series(1,9);
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','Excess')$$,'P0001',NULL,'Database enforces ten sends per minute');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"a7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"d8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.message_inbox()),0::bigint,'Unverified device cannot list conversations');
SELECT is((SELECT count(*) FROM public.messages),0::bigint,'Unverified device cannot read messages');
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','a7777777-7777-4777-8777-777777777777','Unverified')$$,'42501',NULL,'Unverified device cannot send');
RESET ROLE;
DELETE FROM public.listings WHERE id='d7777777-7777-4777-8777-777777777777';
SELECT set_config('request.jwt.claims','{"sub":"b7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"b8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT listing_id FROM public.conversations WHERE id='f7777777-7777-4777-8777-777777777777'),NULL::uuid,'Deleted listing clears link');
SELECT is((SELECT count(*) FROM public.messages WHERE conversation_id='f7777777-7777-4777-8777-777777777777'),11::bigint,'Deleted listing preserves conversation history');
SELECT throws_ok($$INSERT INTO public.messages(conversation_id,sender_id,content) VALUES ('f7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777','Deleted listing')$$,'42501',NULL,'Deleted listing closes sending');
RESET ROLE;
SELECT ok(NOT has_column_privilege('authenticated','public.conversations','buyer_id','UPDATE'),'Participants cannot be reassigned');
SELECT ok(NOT has_table_privilege('authenticated','public.messages','DELETE'),'Students cannot erase message history');
SELECT ok(NOT has_column_privilege('authenticated','public.messages','is_read','INSERT'),'Senders cannot insert a read receipt');
SELECT ok(NOT has_column_privilege('authenticated','public.conversations','created_at','INSERT'),'Conversation dates are server controlled');
SELECT set_config('request.jwt.claims','{"sub":"b7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"d8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.message_reports),0::bigint,'Unverified device cannot read reports');
SELECT throws_ok($$INSERT INTO public.message_reports(message_id,reporter_id,reason) VALUES ('a9999999-9999-4999-8999-999999999999','b7777777-7777-4777-8777-777777777777','Unverified report')$$,'42501',NULL,'Unverified device cannot create reports');
RESET ROLE;
DELETE FROM auth.users WHERE id='a7777777-7777-4777-8777-777777777777';
SELECT set_config('request.jwt.claims','{"sub":"b7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"b8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT buyer_id FROM public.conversations WHERE id='f7777777-7777-4777-8777-777777777777'),NULL::uuid,'Deleted account clears the participant reference');
SELECT is((SELECT count(*) FROM public.conversations WHERE id='f7777777-7777-4777-8777-777777777777'),1::bigint,'Remaining participant can still open the conversation');
RESET ROLE;
INSERT INTO public.conversations(buyer_id,seller_id,created_at)
SELECT 'c7777777-7777-4777-8777-777777777777','b7777777-7777-4777-8777-777777777777',now()-interval '1 day' FROM generate_series(1,30);
SELECT set_config('request.jwt.claims','{"sub":"c7777777-7777-4777-8777-777777777777","role":"authenticated","session_id":"c8888888-8888-4888-8888-888888888888"}',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.message_inbox()),25::bigint,'Inbox page is bounded to 25 conversations');
SELECT is((SELECT count(*) FROM public.message_inbox(25)),5::bigint,'Second inbox page contains the remaining conversations');
SELECT is((SELECT count(*) FROM (SELECT id FROM public.message_inbox() INTERSECT SELECT id FROM public.message_inbox(25)) pages),0::bigint,'Equal-date inbox pages do not overlap');
RESET ROLE;
INSERT INTO public.listings(seller_id,title,status,is_available)
SELECT 'b7777777-7777-4777-8777-777777777777','Local chat rate fixture ' || n,'approved',true FROM generate_series(1,6) n;
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) SELECT id,'c7777777-7777-4777-8777-777777777777',seller_id FROM public.listings WHERE title LIKE 'Local chat rate fixture %' ORDER BY id LIMIT 5$$,'Five new conversations are allowed');
SELECT throws_ok($$INSERT INTO public.conversations(listing_id,buyer_id,seller_id) SELECT id,'c7777777-7777-4777-8777-777777777777',seller_id FROM public.listings WHERE title LIKE 'Local chat rate fixture %' ORDER BY id OFFSET 5 LIMIT 1$$,'P0001',NULL,'Sixth conversation in a minute is rejected');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
