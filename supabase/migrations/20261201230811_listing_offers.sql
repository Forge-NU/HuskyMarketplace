-- Offers link to the reviewed listing conversations from #60.
DO $$ BEGIN IF to_regprocedure('public.message_inbox(integer,uuid)') IS NULL THEN RAISE EXCEPTION 'Install the reviewed messaging migration first'; END IF; END $$;

CREATE TABLE public.offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  buyer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  seller_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  proposed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  amount numeric(10,2) NOT NULL CHECK(amount > 0 AND amount <= 999999.99),
  note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','countered','accepted','declined','withdrawn')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(buyer_id<>seller_id)
);
CREATE UNIQUE INDEX offers_one_active_per_buyer ON public.offers(listing_id,buyer_id,seller_id) WHERE state IN ('pending','countered','accepted');
CREATE UNIQUE INDEX offers_one_accepted_per_listing ON public.offers(listing_id) WHERE state='accepted';
CREATE INDEX offers_buyer_date ON public.offers(buyer_id,updated_at DESC);
CREATE INDEX offers_seller_date ON public.offers(seller_id,updated_at DESC);
CREATE INDEX offers_proposer ON public.offers(proposed_by);
CREATE INDEX offers_updated_by ON public.offers(updated_by);
CREATE TABLE public.offer_events (
  offer_id uuid NOT NULL REFERENCES public.offers(id) ON DELETE CASCADE,
  version integer NOT NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  state text NOT NULL,
  amount numeric(10,2) NOT NULL,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(offer_id,version)
);
CREATE INDEX offer_events_actor_date ON public.offer_events(actor_id,created_at DESC);
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offer_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offers,public.offer_events FROM anon,authenticated;
GRANT SELECT ON public.offers,public.offer_events TO authenticated;
GRANT INSERT(id,listing_id,buyer_id,seller_id,proposed_by,amount,note) ON public.offers TO authenticated;
GRANT UPDATE(state,proposed_by,amount,note) ON public.offers TO authenticated;
GRANT INSERT(offer_id,version,actor_id,state,amount,note) ON public.offer_events TO authenticated;
CREATE POLICY "Participants read offers" ON public.offers FOR SELECT TO authenticated USING ((SELECT auth.uid()) IN (buyer_id,seller_id));
CREATE POLICY "Buyers offer on available listings" ON public.offers FOR INSERT TO authenticated
WITH CHECK (buyer_id=(SELECT auth.uid()) AND proposed_by=buyer_id AND state='pending' AND version=1
  AND updated_by=buyer_id AND buyer_id<>seller_id
  AND EXISTS (SELECT 1 FROM public.listings l WHERE l.id=listing_id AND l.seller_id=offers.seller_id AND l.status='approved' AND l.is_available=true AND l.price>0));
CREATE POLICY "Participants respond to offers" ON public.offers FOR UPDATE TO authenticated
USING ((SELECT auth.uid()) IN (buyer_id,seller_id))
WITH CHECK ((SELECT auth.uid()) IN (buyer_id,seller_id) AND buyer_id IS NOT NULL AND seller_id IS NOT NULL
  AND (state IN ('declined','withdrawn') OR EXISTS (SELECT 1 FROM public.listings l WHERE l.id=listing_id AND l.status='approved' AND l.is_available=true)));
CREATE POLICY "Participants read offer history" ON public.offer_events FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.offers o WHERE o.id=offer_id));
CREATE POLICY "Offer events match the current offer" ON public.offer_events FOR INSERT TO authenticated
WITH CHECK (actor_id=(SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.offers o WHERE o.id=offer_id
  AND o.version=offer_events.version AND o.updated_by=actor_id AND o.state=offer_events.state AND o.amount=offer_events.amount AND o.note=offer_events.note));
CREATE POLICY verified_device_required ON public.offers AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT private.device_access_allowed())) WITH CHECK ((SELECT private.device_access_allowed()));
CREATE POLICY verified_device_required ON public.offer_events AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT private.device_access_allowed())) WITH CHECK ((SELECT private.device_access_allowed()));

CREATE FUNCTION private.prepare_offer() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  -- Foreign-key cleanup clears references without creating a new negotiation.
  IF TG_OP='UPDATE' AND pg_trigger_depth()>1 AND NEW.state=OLD.state AND NEW.amount=OLD.amount AND NEW.note=OLD.note AND NEW.version=OLD.version THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,128));
  IF (SELECT count(*) FROM public.offer_events WHERE actor_id=auth.uid() AND created_at>now()-interval '1 minute')>=20 THEN
    RAISE EXCEPTION 'Please wait before responding again' USING ERRCODE='P0001';
  END IF;
  IF TG_OP='INSERT' THEN
    IF (SELECT count(*) FROM public.offers WHERE buyer_id=auth.uid() AND created_at>now()-interval '1 minute')>=5 THEN
      RAISE EXCEPTION 'Please wait before making more offers' USING ERRCODE='P0001';
    END IF;
    NEW.created_at:=clock_timestamp(); NEW.version:=1;
  ELSE
    IF auth.uid() NOT IN (OLD.buyer_id,OLD.seller_id) THEN RAISE EXCEPTION 'Participant required' USING ERRCODE='42501'; END IF;
    IF OLD.state IN ('declined','withdrawn') OR (OLD.state='accepted' AND NEW.state<>'withdrawn') THEN
      RAISE EXCEPTION 'This offer is already closed' USING ERRCODE='22023';
    END IF;
    IF NEW.state='countered' AND OLD.state IN ('pending','countered') THEN
      IF auth.uid()=OLD.proposed_by OR NEW.proposed_by IS DISTINCT FROM auth.uid() OR NEW.amount=OLD.amount THEN
        RAISE EXCEPTION 'Only the recipient can propose a different amount' USING ERRCODE='42501';
      END IF;
    ELSE
      IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW.note IS DISTINCT FROM OLD.note OR NEW.proposed_by IS DISTINCT FROM OLD.proposed_by THEN
        RAISE EXCEPTION 'Amounts and notes only change with a counteroffer' USING ERRCODE='42501';
      END IF;
      IF NEW.state IN ('accepted','declined') THEN
        IF auth.uid()=OLD.proposed_by THEN RAISE EXCEPTION 'Only the recipient can respond' USING ERRCODE='42501'; END IF;
      ELSIF NEW.state='withdrawn' THEN
        IF OLD.state<>'accepted' AND auth.uid()<>OLD.proposed_by THEN RAISE EXCEPTION 'Only the proposer can withdraw' USING ERRCODE='42501'; END IF;
      ELSE RAISE EXCEPTION 'Invalid offer action' USING ERRCODE='22023'; END IF;
    END IF;
    NEW.version:=OLD.version+1;
  END IF;
  NEW.updated_by:=auth.uid(); NEW.updated_at:=clock_timestamp(); NEW.note:=btrim(NEW.note);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_offer() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prepare_offer BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION private.prepare_offer();
CREATE FUNCTION private.record_offer_event() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.version=OLD.version THEN RETURN NEW; END IF;
  INSERT INTO public.offer_events(offer_id,version,actor_id,state,amount,note) VALUES(NEW.id,NEW.version,NEW.updated_by,NEW.state,NEW.amount,NEW.note);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.record_offer_event() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER record_offer_event AFTER INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION private.record_offer_event();


CREATE POLICY "Sellers contact buyers with an offer" ON public.conversations FOR INSERT TO authenticated
WITH CHECK (seller_id=(SELECT auth.uid()) AND buyer_id<>seller_id
  AND EXISTS (SELECT 1 FROM public.offers o WHERE o.listing_id=conversations.listing_id
    AND o.buyer_id=conversations.buyer_id AND o.seller_id=conversations.seller_id)
  AND EXISTS (SELECT 1 FROM public.listings l WHERE l.id=listing_id AND l.seller_id=conversations.seller_id AND l.status='approved' AND l.is_available=true));
