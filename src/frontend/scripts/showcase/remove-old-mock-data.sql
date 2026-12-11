-- Record of the old mock data removal (#51). Already run on production on
-- 12/9/2026: the five early mock accounts and their listings were deleted.
-- Kept as a reference. This query is read-only and should now return no rows.
SELECT p.username, p.user_id, l.title
FROM public.profiles p
LEFT JOIN public.listings l ON l.seller_id = p.user_id
WHERE p.username IN ('jsmith', 'mgarcia', 'akim', 'rpatel', 'cwright')
ORDER BY p.username;
