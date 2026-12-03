-- Existing unlinked conversations stay private until their listing is known.
ALTER TABLE public.conversations
  ADD COLUMN buyer_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN seller_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  ADD COLUMN buyer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN seller_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT conversation_distinct_students CHECK (buyer_id <> seller_id),
  ADD CONSTRAINT conversation_listing_students_unique UNIQUE (listing_id, buyer_id, seller_id);

CREATE INDEX conversations_buyer ON public.conversations(buyer_id);
CREATE INDEX conversations_seller ON public.conversations(seller_id);
CREATE INDEX messages_conversation_date ON public.messages(conversation_id, created_at DESC, id DESC);
CREATE INDEX messages_sender_date ON public.messages(sender_id, created_at DESC);

REVOKE ALL ON public.conversations, public.conversation_participants, public.messages FROM anon, authenticated;
GRANT UPDATE (buyer_blocked, seller_blocked) ON public.conversations TO authenticated;
GRANT SELECT ON public.conversations, public.messages TO authenticated;
GRANT INSERT (id, listing_id, buyer_id, seller_id) ON public.conversations TO authenticated;
GRANT INSERT (id, conversation_id, sender_id, content) ON public.messages TO authenticated;
GRANT UPDATE (is_read) ON public.messages TO authenticated;

CREATE POLICY "Students read their conversations" ON public.conversations
FOR SELECT TO authenticated
USING ((SELECT auth.uid()) IN (buyer_id, seller_id));

CREATE POLICY "Buyers contact the listing seller" ON public.conversations
FOR INSERT TO authenticated
WITH CHECK (
  buyer_id = (SELECT auth.uid()) AND buyer_id <> seller_id
  AND EXISTS (SELECT 1 FROM public.listings l
    WHERE l.id = listing_id AND l.seller_id = conversations.seller_id
      AND l.status = 'approved' AND l.is_available = true)
);

CREATE POLICY "Participants read messages" ON public.messages
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id));

CREATE POLICY "Participants send their own messages" ON public.messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid()) AND is_read = false
  AND length(btrim(content)) BETWEEN 1 AND 1000
  AND EXISTS (SELECT 1 FROM public.conversations c
    JOIN public.listings l ON l.id = c.listing_id
    WHERE c.id = conversation_id AND c.buyer_id IS NOT NULL AND c.seller_id IS NOT NULL
      AND NOT c.buyer_blocked AND NOT c.seller_blocked
      AND l.status = 'approved' AND l.is_available = true)
);

CREATE POLICY "Recipients mark received messages read" ON public.messages
FOR UPDATE TO authenticated
USING (sender_id <> (SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id))
WITH CHECK (sender_id <> (SELECT auth.uid()) AND is_read = true
  AND EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id));

-- Keep client clocks and concurrent sends from bypassing the message limit.
CREATE FUNCTION private.prepare_message() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.sender_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Invalid sender' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 27));
  IF NOT EXISTS (SELECT 1 FROM public.messages WHERE id = NEW.id)
    AND (SELECT count(*) FROM public.messages
      WHERE sender_id = auth.uid() AND created_at > now() - interval '1 minute') >= 10 THEN
    RAISE EXCEPTION 'Please wait a minute before sending more messages' USING ERRCODE = 'P0001';
  END IF;
  NEW.content := btrim(NEW.content);
  NEW.created_at := clock_timestamp();
  NEW.is_read := false;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_message() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prepare_message BEFORE INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION private.prepare_message();

-- The caller's RLS applies to conversations and each message subquery.
CREATE FUNCTION public.message_inbox(p_offset integer DEFAULT 0, p_conversation uuid DEFAULT NULL)
RETURNS TABLE (id uuid, listing_id uuid, buyer_id uuid, seller_id uuid,
  last_message jsonb, unread bigint, activity_at timestamptz, buyer_blocked boolean, seller_blocked boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT c.id, c.listing_id, c.buyer_id, c.seller_id,
    to_jsonb(m),
    (SELECT count(*) FROM public.messages u WHERE u.conversation_id = c.id
      AND u.sender_id <> auth.uid() AND u.is_read = false),
    coalesce(m.created_at, c.created_at), c.buyer_blocked, c.seller_blocked
  FROM public.conversations c
  LEFT JOIN LATERAL (SELECT id, content, sender_id, created_at, is_read
    FROM public.messages WHERE conversation_id = c.id
    ORDER BY created_at DESC, id DESC LIMIT 1) m ON true
  WHERE p_conversation IS NULL OR c.id = p_conversation
  ORDER BY coalesce(m.created_at, c.created_at) DESC, c.id DESC
  LIMIT 25 OFFSET greatest(0, least(p_offset, 100000));
$$;
REVOKE ALL ON FUNCTION public.message_inbox(integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.message_inbox(integer, uuid) TO authenticated;


CREATE POLICY "Participants set their message preference" ON public.conversations
FOR UPDATE TO authenticated
USING ((SELECT auth.uid()) IN (buyer_id, seller_id))
WITH CHECK ((SELECT auth.uid()) IN (buyer_id, seller_id));

CREATE FUNCTION private.check_conversation_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 28));
    IF (SELECT count(*) FROM public.conversations
      WHERE buyer_id = auth.uid() AND created_at > now() - interval '1 minute') >= 5 THEN
      RAISE EXCEPTION 'Please wait before starting more conversations' USING ERRCODE = 'P0001';
    END IF;
  ELSIF (auth.uid() = OLD.buyer_id AND NEW.seller_blocked IS DISTINCT FROM OLD.seller_blocked)
    OR (auth.uid() = OLD.seller_id AND NEW.buyer_blocked IS DISTINCT FROM OLD.buyer_blocked) THEN
    RAISE EXCEPTION 'Cannot change another student message preference' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.check_conversation_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_conversation_change BEFORE INSERT OR UPDATE ON public.conversations
FOR EACH ROW EXECUTE FUNCTION private.check_conversation_change();

CREATE TABLE public.message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, reporter_id)
);
CREATE INDEX message_reports_reporter ON public.message_reports(reporter_id);
ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.message_reports FROM anon, authenticated;
GRANT SELECT ON public.message_reports TO authenticated;
GRANT INSERT (id, message_id, reporter_id, reason) ON public.message_reports TO authenticated;
CREATE POLICY "Students read their message reports" ON public.message_reports
FOR SELECT TO authenticated USING (reporter_id = (SELECT auth.uid()));
CREATE POLICY "Participants report received messages" ON public.message_reports
FOR INSERT TO authenticated WITH CHECK (
  reporter_id = (SELECT auth.uid()) AND EXISTS (
    SELECT 1 FROM public.messages m WHERE m.id = message_id AND m.sender_id <> (SELECT auth.uid())
  )
);
CREATE POLICY verified_device_required ON public.message_reports AS RESTRICTIVE
FOR ALL TO authenticated
USING ((SELECT private.device_access_allowed()))
WITH CHECK ((SELECT private.device_access_allowed()));
