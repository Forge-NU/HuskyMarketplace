-- Removes the old mock listings and their mock accounts so the
-- Showcase only shows current demo data.
-- Run once in the production SQL Editor. Safe to re-run: does nothing once removed.
BEGIN;

-- Preview: the accounts and listings that will be removed.
SELECT p.username, l.title, l.status
FROM public.profiles p
LEFT JOIN public.listings l ON l.seller_id = p.user_id
WHERE p.username IN ('jsmith', 'mgarcia', 'akim', 'rpatel', 'cwright')
ORDER BY p.username;

-- Deleting the accounts also deletes their profiles, listings, photo rows,
-- and saves of those listings.
DELETE FROM auth.users
WHERE id IN (
  SELECT user_id FROM public.profiles
  WHERE username IN ('jsmith', 'mgarcia', 'akim', 'rpatel', 'cwright')
);

COMMIT;
