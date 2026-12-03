-- Keep the existing version helper independent of the caller's search path.
ALTER FUNCTION public.listing_workflow_version() SET search_path = '';
