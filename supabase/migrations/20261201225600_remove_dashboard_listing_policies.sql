-- Remove listing and report policies that were added from the SQL Editor
-- on production and never recorded in a migration (#22).

DROP POLICY IF EXISTS "Sellers can create their own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can update their own listings" ON public.listings;
DROP POLICY IF EXISTS "Public can view active listings" ON public.listings;
DROP POLICY IF EXISTS "Users can file their own reports" ON public.reports;
DROP POLICY IF EXISTS "Users can view their own filed reports" ON public.reports;
DROP FUNCTION IF EXISTS public.mark_listing_sold(uuid);

DROP POLICY IF EXISTS "Sellers can view their own listings" ON public.listings;

CREATE POLICY "Sellers can view their own listings"
ON public.listings
FOR SELECT
TO authenticated
USING (
    seller_id = (SELECT auth.uid())
);