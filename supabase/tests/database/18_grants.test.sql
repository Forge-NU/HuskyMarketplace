-- Grants cleanup (#38): students and logged-out users keep only the table
-- access the app needs, and new tables start with no access for them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

-- Leftover baseline privileges
select is_empty(
  $$ select r || ' has ' || p || ' on ' || t
     from unnest(array['categories', 'conversation_participants', 'conversations',
                       'listing_photos', 'listings', 'messages', 'profiles',
                       'reports', 'reviews', 'saved_items',
                       'student_verifications', 'transactions']) as t,
          unnest(array['anon', 'authenticated']) as r,
          unnest(array['MAINTAIN', 'REFERENCES', 'TRIGGER', 'TRUNCATE']) as p
     where has_table_privilege(r, 'public.' || t, p) $$,
  'Students and logged-out users have no leftover table privileges'
);

-- Saved items keep the grants from #58
select ok(
  has_table_privilege('authenticated', 'public.saved_items', 'SELECT'),
  'Students can still read their saved items'
);
select ok(
  has_table_privilege('authenticated', 'public.saved_items', 'INSERT'),
  'Students can still save items'
);
select ok(
  has_table_privilege('authenticated', 'public.saved_items', 'DELETE'),
  'Students can still remove saved items'
);

-- New tables start with no access
create table public.grants_default_probe (id int);

select is_empty(
  $$ select r || ' has ' || p
     from unnest(array['anon', 'authenticated']) as r,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE',
                       'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) as p
     where has_table_privilege(r, 'public.grants_default_probe', p) $$,
  'A new table gives students and logged-out users no access by default'
);

select * from finish();
rollback;
