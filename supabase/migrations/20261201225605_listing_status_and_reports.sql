-- Apply after the reviewed moderator-role migration from #10.
DO $$ BEGIN
  IF to_regprocedure('public.is_moderator()') IS NULL THEN
    RAISE EXCEPTION 'The reviewed moderator-role migration must be installed first';
  END IF;
END $$;

GRANT UPDATE (status, is_available) ON public.listings TO authenticated;
CREATE POLICY "Owners mark approved listings sold" ON public.listings FOR UPDATE TO authenticated
USING (seller_id = (SELECT auth.uid()) AND status = 'approved' AND is_available = true)
WITH CHECK (seller_id = (SELECT auth.uid()) AND status = 'sold' AND is_available = false AND sold_at IS NOT NULL);
CREATE POLICY "Students can view sold listings" ON public.listings FOR SELECT TO authenticated
USING (status = 'sold');

CREATE FUNCTION private.record_sold_time() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN NEW.updated_at := clock_timestamp(); END IF;
  IF NEW.status = 'sold' AND OLD.status <> 'sold' THEN
    NEW.sold_at := clock_timestamp(); NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.record_sold_time() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_sold_time BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION private.record_sold_time();

CREATE UNIQUE INDEX reports_one_open_listing_per_student ON public.reports(reporter_id, listing_id)
WHERE listing_id IS NOT NULL AND status = 'open';
CREATE INDEX reports_reporter_date ON public.reports(reporter_id, created_at DESC);
CREATE INDEX reports_open_date ON public.reports(created_at) WHERE status = 'open';
REVOKE ALL ON public.reports FROM anon, authenticated;
GRANT SELECT ON public.reports TO authenticated;
GRANT INSERT (id, reporter_id, listing_id, reason, description) ON public.reports TO authenticated;
CREATE POLICY "Students read their reports" ON public.reports FOR SELECT TO authenticated
USING (reporter_id = (SELECT auth.uid()));
CREATE POLICY "Moderators read reports" ON public.reports FOR SELECT TO authenticated
USING ((SELECT public.is_moderator()));
CREATE POLICY "Students report visible listings" ON public.reports FOR INSERT TO authenticated
WITH CHECK (reporter_id = (SELECT auth.uid()) AND status = 'open' AND review_id IS NULL
  AND length(btrim(reason)) BETWEEN 1 AND 100 AND coalesce(length(description),0) <= 1000
  AND EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id
    AND l.seller_id <> (SELECT auth.uid()) AND l.status IN ('approved','sold')));

CREATE FUNCTION private.check_listing_report() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 22));
  IF (SELECT count(*) FROM public.reports WHERE reporter_id = auth.uid() AND created_at > now() - interval '5 minutes') >= 3 THEN
    RAISE EXCEPTION 'Please wait before sending more reports' USING ERRCODE = 'P0001';
  END IF;
  NEW.reason := btrim(NEW.reason); NEW.created_at := clock_timestamp(); NEW.updated_at := NEW.created_at;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.check_listing_report() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_listing_report BEFORE INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION private.check_listing_report();

CREATE TABLE public.listing_report_decisions (
  report_id uuid PRIMARY KEY REFERENCES public.reports(id) ON DELETE CASCADE,
  moderator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('dismiss','remove')),
  decided_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.listing_report_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_report_decisions FROM PUBLIC, anon, authenticated;

-- Moderator operations still run through RLS. No role receives approval access.
CREATE FUNCTION public.resolve_listing_report(p_id uuid, p_action text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_listing uuid; v_state text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.device_session_verified() OR NOT public.is_moderator() THEN
    RAISE EXCEPTION 'Moderator access required' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('dismiss','remove') OR p_action IS NULL THEN
    RAISE EXCEPTION 'Choose dismiss or remove' USING ERRCODE = '22023';
  END IF;
  SELECT listing_id,status INTO v_listing,v_state FROM public.reports WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR v_state <> 'open' THEN RETURN false; END IF;
  IF p_action='remove' THEN
    UPDATE public.listings SET status='blocked',is_available=false WHERE id=v_listing;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  UPDATE public.reports SET status=CASE WHEN p_action='remove' THEN 'actioned' ELSE 'dismissed' END,updated_at=now() WHERE id=p_id;
  INSERT INTO public.listing_report_decisions(report_id,moderator_id,action) VALUES(p_id,auth.uid(),p_action);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_listing_report(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_listing_report(uuid,text) TO authenticated;


GRANT UPDATE (status, updated_at) ON public.reports TO authenticated;
CREATE POLICY "Moderators resolve open reports" ON public.reports FOR UPDATE TO authenticated
USING ((SELECT public.is_moderator()) AND status='open')
WITH CHECK ((SELECT public.is_moderator()) AND (status='dismissed' OR (status='actioned' AND EXISTS (SELECT 1 FROM public.listings l WHERE l.id=listing_id AND l.status='blocked'))));
CREATE POLICY "Moderators inspect reported listings" ON public.listings FOR SELECT TO authenticated
USING ((SELECT public.is_moderator()));
CREATE POLICY "Moderators remove reported listings" ON public.listings FOR UPDATE TO authenticated
USING ((SELECT public.is_moderator()) AND status IN ('approved','pending','sold')
  AND EXISTS (SELECT 1 FROM public.reports r WHERE r.listing_id=listings.id AND r.status='open'))
WITH CHECK ((SELECT public.is_moderator()) AND status='blocked' AND is_available=false);
GRANT INSERT (report_id, moderator_id, action) ON public.listing_report_decisions TO authenticated;
CREATE POLICY "Moderators record their report decisions" ON public.listing_report_decisions FOR INSERT TO authenticated
WITH CHECK ((SELECT public.is_moderator()) AND moderator_id=(SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.reports r WHERE r.id=report_id
    AND r.status=CASE action WHEN 'remove' THEN 'actioned' ELSE 'dismissed' END));
CREATE POLICY verified_device_required ON public.listing_report_decisions AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT private.device_access_allowed())) WITH CHECK ((SELECT private.device_access_allowed()));

CREATE FUNCTION private.record_report_time() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END;
$$;
REVOKE ALL ON FUNCTION private.record_report_time() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER record_report_time BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION private.record_report_time();
