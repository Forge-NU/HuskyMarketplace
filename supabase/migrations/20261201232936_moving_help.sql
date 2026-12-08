DO $$ BEGIN
 IF to_regprocedure('public.message_inbox(integer,uuid)') IS NULL OR to_regprocedure('public.is_moderator()') IS NULL THEN
  RAISE EXCEPTION 'Install the reviewed messaging and moderator-role migrations first';
 END IF;
END $$;
CREATE TABLE public.moving_posts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('offer','request')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 3 AND 100),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 1000),
 category text NOT NULL CHECK(category IN ('Carrying & loading','Pickup & delivery','Furniture assembly','Packing & organizing')),
 area text NOT NULL CHECK(area IN ('Fenway','West Village','East Village','LightView','Ruggles','Other near campus')),
 rate numeric(10,2) NOT NULL CHECK(rate>=0 AND rate<=999999.99),
 rate_type text NOT NULL CHECK(rate_type IN ('hour','total','free')), CHECK((rate=0)=(rate_type='free')),
 scheduled_date date, availability text NOT NULL DEFAULT '' CHECK(length(availability)<=100),
 moderation_state text NOT NULL DEFAULT 'draft' CHECK(moderation_state IN ('draft','pending','approved','blocked')),
 review_reason text NOT NULL DEFAULT '' CHECK(length(review_reason)<=300),
 job_state text NOT NULL DEFAULT 'open' CHECK(job_state IN ('open','accepted','completed','cancelled')),
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english',coalesce(title,'')||' '||coalesce(description,''))) STORED
);
CREATE INDEX moving_posts_owner_date ON public.moving_posts(owner_id,created_at DESC);
CREATE INDEX moving_posts_available ON public.moving_posts(kind,created_at DESC) WHERE moderation_state='approved' AND job_state='open';
CREATE INDEX moving_posts_search ON public.moving_posts USING gin(search_vector);
CREATE TABLE public.moving_interests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid NOT NULL REFERENCES public.moving_posts(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500), state text NOT NULL DEFAULT 'interested' CHECK(state IN ('interested','withdrawn','declined')),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(post_id,user_id)
);
CREATE INDEX moving_interests_user_date ON public.moving_interests(user_id,created_at DESC);
CREATE TABLE public.moving_assignments (
 post_id uuid PRIMARY KEY REFERENCES public.moving_posts(id) ON DELETE CASCADE,
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),CHECK(owner_id<>user_id)
);
CREATE INDEX moving_assignments_user ON public.moving_assignments(user_id);
CREATE INDEX moving_assignments_owner ON public.moving_assignments(owner_id);
CREATE TABLE public.moving_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),post_id uuid NOT NULL REFERENCES public.moving_posts(id) ON DELETE CASCADE,
 reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','dismissed','actioned')),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX moving_reports_one_open ON public.moving_reports(post_id,reporter_id) WHERE state='open';
CREATE INDEX moving_reports_reporter ON public.moving_reports(reporter_id,created_at DESC);
CREATE INDEX moving_reports_open ON public.moving_reports(created_at) WHERE state='open';
ALTER TABLE public.moving_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moving_interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moving_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moving_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.moving_posts,public.moving_interests,public.moving_assignments,public.moving_reports FROM anon,authenticated;
GRANT SELECT ON public.moving_posts,public.moving_interests,public.moving_assignments,public.moving_reports TO authenticated;
GRANT INSERT(id,owner_id,kind,title,description,category,area,rate,rate_type,scheduled_date,availability) ON public.moving_posts TO authenticated;
GRANT UPDATE(kind,title,description,category,area,rate,rate_type,scheduled_date,availability,moderation_state,review_reason,job_state) ON public.moving_posts TO authenticated;
GRANT INSERT(id,post_id,user_id,note) ON public.moving_interests TO authenticated;
GRANT UPDATE(note,state) ON public.moving_interests TO authenticated;
GRANT INSERT(post_id,owner_id,user_id) ON public.moving_assignments TO authenticated;
GRANT DELETE ON public.moving_assignments TO authenticated;
GRANT INSERT(id,post_id,reporter_id,reason) ON public.moving_reports TO authenticated;
GRANT UPDATE(state) ON public.moving_reports TO authenticated;

CREATE POLICY "Students read published moving posts" ON public.moving_posts FOR SELECT TO authenticated
USING(owner_id=(SELECT auth.uid()) OR moderation_state='approved' OR (SELECT public.is_moderator()));
CREATE POLICY "Students create their moving drafts" ON public.moving_posts FOR INSERT TO authenticated
WITH CHECK(owner_id=(SELECT auth.uid()) AND moderation_state='draft' AND job_state='open');
CREATE POLICY "Owners and moderators update moving posts" ON public.moving_posts FOR UPDATE TO authenticated
USING(owner_id=(SELECT auth.uid()) OR (SELECT public.is_moderator()) OR current_setting('app.moving_release',true)=id::text||':'||(SELECT auth.uid())::text)
WITH CHECK(owner_id=(SELECT auth.uid()) OR (SELECT public.is_moderator()) OR (job_state='open' AND current_setting('app.moving_release',true)=id::text||':'||(SELECT auth.uid())::text));
CREATE POLICY "Students read their moving interest" ON public.moving_interests FOR SELECT TO authenticated
USING(user_id=(SELECT auth.uid()) OR EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.owner_id=(SELECT auth.uid())));
CREATE POLICY "Students express interest in public posts" ON public.moving_interests FOR INSERT TO authenticated
WITH CHECK(user_id=(SELECT auth.uid()) AND state='interested' AND EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.owner_id<>user_id AND p.moderation_state='approved' AND p.job_state='open'));
CREATE POLICY "Students manage relevant interest" ON public.moving_interests FOR UPDATE TO authenticated
USING(user_id=(SELECT auth.uid()) OR EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.owner_id=(SELECT auth.uid())))
WITH CHECK(user_id=(SELECT auth.uid()) OR EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.owner_id=(SELECT auth.uid())));
CREATE POLICY "Assignments stay between participants" ON public.moving_assignments FOR SELECT TO authenticated
USING((SELECT auth.uid()) IN (owner_id,user_id));
CREATE POLICY "Owners choose an interested student" ON public.moving_assignments FOR INSERT TO authenticated
WITH CHECK(owner_id=(SELECT auth.uid()) AND user_id<>owner_id
 AND EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.owner_id=moving_assignments.owner_id AND p.moderation_state='approved' AND p.job_state='open')
 AND EXISTS(SELECT 1 FROM public.moving_interests i WHERE i.post_id=moving_assignments.post_id AND i.user_id=moving_assignments.user_id AND i.state='interested'));
CREATE POLICY "Participants release an active assignment" ON public.moving_assignments FOR DELETE TO authenticated
USING((SELECT auth.uid()) IN (owner_id,user_id) AND EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.moderation_state='approved' AND p.job_state IN ('open','accepted')));
CREATE POLICY "Reporters and moderators read moving reports" ON public.moving_reports FOR SELECT TO authenticated
USING(reporter_id=(SELECT auth.uid()) OR (SELECT public.is_moderator()));
CREATE POLICY "Students report other published posts" ON public.moving_reports FOR INSERT TO authenticated
WITH CHECK(reporter_id=(SELECT auth.uid()) AND state='open' AND EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.owner_id<>reporter_id AND p.moderation_state='approved'));
CREATE POLICY "Moderators resolve moving reports" ON public.moving_reports FOR UPDATE TO authenticated
USING((SELECT public.is_moderator()) AND state='open')
WITH CHECK((SELECT public.is_moderator()) AND (state='dismissed' OR (state='actioned' AND EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=post_id AND p.moderation_state='blocked'))));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['moving_posts','moving_interests','moving_assignments','moving_reports'] LOOP
 EXECUTE format('CREATE POLICY verified_device_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT private.device_access_allowed())) WITH CHECK ((SELECT private.device_access_allowed()))',t);
END LOOP;END $$;

CREATE FUNCTION private.prepare_moving_post() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_uid uuid:=auth.uid(); v_content_changed boolean;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text,129));
  IF (SELECT count(*) FROM public.moving_posts WHERE owner_id=v_uid AND created_at>now()-interval '1 minute')>=5 THEN RAISE EXCEPTION 'Please wait before creating more posts' USING ERRCODE='P0001'; END IF;
  NEW.created_at:=clock_timestamp(); NEW.version:=1;
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.id::text,132));
  v_content_changed:=(to_jsonb(NEW)-ARRAY['moderation_state','review_reason','job_state','version','updated_at','search_vector']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['moderation_state','review_reason','job_state','version','updated_at','search_vector']);
  IF NEW.moderation_state IS DISTINCT FROM OLD.moderation_state THEN
   IF OLD.owner_id=v_uid AND NEW.review_reason=OLD.review_reason AND NEW.job_state=OLD.job_state AND OLD.job_state='open'
    AND ((OLD.moderation_state='draft' AND NEW.moderation_state='pending') OR (OLD.moderation_state IN ('pending','approved') AND NEW.moderation_state='draft')) THEN NULL;
   ELSIF public.is_moderator() AND OLD.owner_id<>v_uid AND NOT v_content_changed AND NEW.job_state=OLD.job_state
    AND ((OLD.moderation_state='pending' AND NEW.moderation_state IN ('approved','blocked')) OR (OLD.moderation_state='approved' AND NEW.moderation_state='blocked')) THEN
    IF NEW.moderation_state='blocked' AND length(btrim(NEW.review_reason))=0 THEN RAISE EXCEPTION 'Give a reason for blocking this post' USING ERRCODE='22023'; END IF;
    IF NEW.moderation_state='approved' THEN NEW.review_reason:=''; END IF;
   ELSE RAISE EXCEPTION 'Moving review transition not allowed' USING ERRCODE='42501'; END IF;
  ELSIF NEW.job_state IS DISTINCT FROM OLD.job_state THEN
   IF v_content_changed OR NEW.review_reason IS DISTINCT FROM OLD.review_reason OR OLD.moderation_state NOT IN ('draft','approved') THEN RAISE EXCEPTION 'Task changes cannot edit the post' USING ERRCODE='42501'; END IF;
   IF OLD.owner_id=v_uid THEN
    IF NOT ((OLD.job_state='open' AND NEW.job_state='cancelled')
      OR (OLD.job_state='open' AND NEW.job_state='accepted' AND EXISTS(SELECT 1 FROM public.moving_assignments a WHERE a.post_id=OLD.id))
      OR (OLD.job_state='accepted' AND NEW.job_state IN ('completed','cancelled'))
      OR (OLD.job_state='accepted' AND NEW.job_state='open' AND NOT EXISTS(SELECT 1 FROM public.moving_assignments a WHERE a.post_id=OLD.id))) THEN RAISE EXCEPTION 'Invalid task status change' USING ERRCODE='42501'; END IF;
   ELSIF NOT (OLD.job_state='accepted' AND NEW.job_state='open' AND current_setting('app.moving_release',true)=OLD.id::text||':'||v_uid::text) THEN
    RAISE EXCEPTION 'Only the owner can change the task status' USING ERRCODE='42501';
   END IF;
  ELSIF NOT (OLD.owner_id=v_uid AND OLD.moderation_state='draft' AND OLD.job_state='open' AND NEW.review_reason=OLD.review_reason) THEN
   RAISE EXCEPTION 'Only private drafts can be edited' USING ERRCODE='42501';
  END IF;
  NEW.version:=OLD.version+1;
 END IF;
 IF (TG_OP='INSERT' OR NEW.scheduled_date IS DISTINCT FROM OLD.scheduled_date) AND NEW.scheduled_date<current_date-1 THEN RAISE EXCEPTION 'Choose a current or upcoming date' USING ERRCODE='22023'; END IF;
 NEW.title:=btrim(NEW.title);NEW.description:=btrim(NEW.description);NEW.availability:=btrim(NEW.availability);NEW.updated_at:=clock_timestamp();
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_moving_post() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prepare_moving_post BEFORE INSERT OR UPDATE ON public.moving_posts FOR EACH ROW EXECUTE FUNCTION private.prepare_moving_post();

CREATE FUNCTION private.prepare_moving_interest() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,130));
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.post_id::text,132));
 IF TG_OP='INSERT' THEN
  IF (SELECT count(*) FROM public.moving_interests WHERE user_id=auth.uid() AND created_at>now()-interval '1 minute')>=5 THEN RAISE EXCEPTION 'Please wait before sending more interest requests' USING ERRCODE='P0001'; END IF;
  NEW.created_at:=clock_timestamp();
 ELSIF OLD.user_id=auth.uid() THEN
  IF OLD.state='declined' OR NEW.state NOT IN ('interested','withdrawn') THEN RAISE EXCEPTION 'Interest cannot be reopened after a decline' USING ERRCODE='42501'; END IF;
  IF NEW.state='interested' AND (OLD.updated_at>now()-interval '10 seconds' OR NOT EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=OLD.post_id AND p.moderation_state='approved' AND p.job_state='open')) THEN RAISE EXCEPTION 'Wait briefly and check that the post is still open' USING ERRCODE='P0001'; END IF;
 ELSIF NOT (NEW.state='declined' AND OLD.state='interested' AND NEW.note=OLD.note AND NOT EXISTS(SELECT 1 FROM public.moving_assignments a WHERE a.post_id=OLD.post_id AND a.user_id=OLD.user_id)) THEN
  RAISE EXCEPTION 'Only the student can edit or withdraw their interest' USING ERRCODE='42501';
 END IF;
 NEW.note:=btrim(NEW.note);NEW.updated_at:=clock_timestamp();RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_moving_interest() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prepare_moving_interest BEFORE INSERT OR UPDATE ON public.moving_interests FOR EACH ROW EXECUTE FUNCTION private.prepare_moving_interest();

CREATE FUNCTION private.sync_moving_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_previous text;
BEGIN
 IF TG_OP='INSERT' THEN
  UPDATE public.moving_posts SET job_state='accepted' WHERE id=NEW.post_id;
  RETURN NEW;
 END IF;
 -- This context comes from an assignment the caller was allowed to delete.
 v_previous:=current_setting('app.moving_release',true);
 PERFORM set_config('app.moving_release',OLD.post_id::text||':'||coalesce(auth.uid()::text,''),true);
 UPDATE public.moving_posts SET job_state='open' WHERE id=OLD.post_id AND job_state='accepted';
 PERFORM set_config('app.moving_release',coalesce(v_previous,''),true);
 RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_moving_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER sync_moving_assignment AFTER INSERT OR DELETE ON public.moving_assignments FOR EACH ROW EXECUTE FUNCTION private.sync_moving_assignment();
CREATE FUNCTION private.release_withdrawn_moving_interest() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN IF NEW.state='withdrawn' THEN DELETE FROM public.moving_assignments WHERE post_id=NEW.post_id AND user_id=NEW.user_id;END IF;RETURN NEW;END;
$$;
REVOKE ALL ON FUNCTION private.release_withdrawn_moving_interest() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER release_withdrawn_moving_interest AFTER UPDATE ON public.moving_interests FOR EACH ROW EXECUTE FUNCTION private.release_withdrawn_moving_interest();
CREATE FUNCTION private.prepare_moving_report() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,131));
  IF (SELECT count(*) FROM public.moving_reports WHERE reporter_id=auth.uid() AND created_at>now()-interval '5 minutes')>=3 THEN RAISE EXCEPTION 'Please wait before sending more reports' USING ERRCODE='P0001';END IF;
  NEW.created_at:=clock_timestamp();NEW.reason:=btrim(NEW.reason);
 END IF;
 NEW.updated_at:=clock_timestamp();RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_moving_report() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prepare_moving_report BEFORE INSERT OR UPDATE ON public.moving_reports FOR EACH ROW EXECUTE FUNCTION private.prepare_moving_report();

CREATE FUNCTION public.review_moving_post(p_id uuid,p_version integer,p_decision text,p_reason text DEFAULT '') RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_moderator() OR NOT public.device_session_verified() THEN RAISE EXCEPTION 'Moderator access required' USING ERRCODE='42501';END IF;
 IF p_decision NOT IN ('approved','blocked') OR p_decision IS NULL THEN RAISE EXCEPTION 'Choose approve or block' USING ERRCODE='22023';END IF;
 UPDATE public.moving_posts SET moderation_state=p_decision,review_reason=coalesce(p_reason,'') WHERE id=p_id AND version=p_version AND moderation_state IN ('pending','approved');
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.review_moving_post(uuid,integer,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_moving_post(uuid,integer,text,text) TO authenticated;
CREATE FUNCTION public.resolve_moving_report(p_id uuid,p_action text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_post uuid;v_state text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_moderator() OR NOT public.device_session_verified() THEN RAISE EXCEPTION 'Moderator access required' USING ERRCODE='42501';END IF;
 IF p_action NOT IN ('dismiss','remove') OR p_action IS NULL THEN RAISE EXCEPTION 'Choose dismiss or remove' USING ERRCODE='22023';END IF;
 SELECT post_id,state INTO v_post,v_state FROM public.moving_reports WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR v_state<>'open' THEN RETURN false;END IF;
 IF p_action='remove' THEN
  UPDATE public.moving_posts SET moderation_state='blocked',review_reason='Removed after review of a student report.' WHERE id=v_post AND moderation_state='approved';
  IF NOT FOUND THEN RETURN false;END IF;
 END IF;
 UPDATE public.moving_reports SET state=CASE p_action WHEN 'remove' THEN 'actioned' ELSE 'dismissed' END WHERE id=p_id;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_moving_report(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.resolve_moving_report(uuid,text) TO authenticated;

ALTER TABLE public.conversations ADD COLUMN moving_post_id uuid REFERENCES public.moving_posts(id) ON DELETE SET NULL,
 ADD CONSTRAINT conversation_one_post_kind CHECK(listing_id IS NULL OR moving_post_id IS NULL);
CREATE UNIQUE INDEX conversations_moving_students ON public.conversations(moving_post_id,buyer_id,seller_id) WHERE moving_post_id IS NOT NULL;
GRANT INSERT(moving_post_id) ON public.conversations TO authenticated;
CREATE FUNCTION private.moving_contact_available(p_post uuid,p_student uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=p_post AND p.moderation_state='approved'
  AND EXISTS(SELECT 1 FROM public.moving_interests i WHERE i.post_id=p.id AND i.user_id=p_student AND i.state='interested')
  AND (p.job_state='open' OR (p.job_state='accepted' AND EXISTS(SELECT 1 FROM public.moving_assignments a WHERE a.post_id=p.id AND a.user_id=p_student))));
$$;
REVOKE ALL ON FUNCTION private.moving_contact_available(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.moving_contact_available(uuid,uuid) TO authenticated;
CREATE POLICY "Moving participants start their conversations" ON public.conversations FOR INSERT TO authenticated
WITH CHECK ((SELECT auth.uid()) IN (buyer_id,seller_id) AND buyer_id<>seller_id
 AND EXISTS(SELECT 1 FROM public.moving_posts p WHERE p.id=moving_post_id AND p.owner_id=seller_id)
 AND private.moving_contact_available(moving_post_id,buyer_id));
CREATE POLICY "Moving participants send messages" ON public.messages FOR INSERT TO authenticated
WITH CHECK (sender_id=(SELECT auth.uid()) AND is_read=false AND length(btrim(content)) BETWEEN 1 AND 1000
 AND EXISTS(SELECT 1 FROM public.conversations c WHERE c.id=conversation_id AND c.buyer_id IS NOT NULL AND c.seller_id IS NOT NULL
  AND NOT c.buyer_blocked AND NOT c.seller_blocked AND private.moving_contact_available(c.moving_post_id,c.buyer_id)));

DROP FUNCTION public.message_inbox(integer,uuid);
CREATE FUNCTION public.message_inbox(p_offset integer DEFAULT 0,p_conversation uuid DEFAULT NULL)
RETURNS TABLE(id uuid,listing_id uuid,buyer_id uuid,seller_id uuid,last_message jsonb,unread bigint,activity_at timestamptz,buyer_blocked boolean,seller_blocked boolean,moving_post_id uuid,can_message boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT c.id,c.listing_id,c.buyer_id,c.seller_id,to_jsonb(m),
  (SELECT count(*) FROM public.messages u WHERE u.conversation_id=c.id AND u.sender_id<>auth.uid() AND u.is_read=false),
  coalesce(m.created_at,c.created_at),c.buyer_blocked,c.seller_blocked,c.moving_post_id,
  (c.buyer_id IS NOT NULL AND c.seller_id IS NOT NULL AND NOT c.buyer_blocked AND NOT c.seller_blocked
   AND (EXISTS(SELECT 1 FROM public.listings l WHERE l.id=c.listing_id AND l.status='approved' AND l.is_available=true)
    OR private.moving_contact_available(c.moving_post_id,c.buyer_id)))
 FROM public.conversations c LEFT JOIN LATERAL (SELECT id,content,sender_id,created_at,is_read FROM public.messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) m ON true
 WHERE p_conversation IS NULL OR c.id=p_conversation
 ORDER BY coalesce(m.created_at,c.created_at) DESC,c.id DESC LIMIT 25 OFFSET greatest(0,least(p_offset,100000));
$$;
REVOKE ALL ON FUNCTION public.message_inbox(integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.message_inbox(integer,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';

CREATE FUNCTION private.lock_moving_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN IF TG_OP='DELETE' THEN PERFORM pg_advisory_xact_lock(hashtextextended(OLD.post_id::text,132));RETURN OLD;END IF; PERFORM pg_advisory_xact_lock(hashtextextended(NEW.post_id::text,132));RETURN NEW; END;
$$;
REVOKE ALL ON FUNCTION private.lock_moving_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lock_moving_assignment BEFORE INSERT OR DELETE ON public.moving_assignments FOR EACH ROW EXECUTE FUNCTION private.lock_moving_assignment();
