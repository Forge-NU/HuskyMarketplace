DO $$ BEGIN
 IF to_regclass('public.message_reports') IS NULL OR to_regprocedure('public.is_moderator()') IS NULL THEN
  RAISE EXCEPTION 'Install the reviewed messaging and moderator-role migrations first';
 END IF;
END $$;
ALTER TABLE public.message_reports
 ADD COLUMN status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','dismissed','actioned')),
 ADD COLUMN reported_content text,
 ADD COLUMN reported_sender uuid REFERENCES auth.users(id) ON DELETE CASCADE,
 ADD COLUMN conversation_id uuid REFERENCES public.conversations(id) ON DELETE CASCADE,
 ADD COLUMN reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 ADD COLUMN reviewed_at timestamptz;
UPDATE public.message_reports r SET reported_content=m.content,reported_sender=m.sender_id,conversation_id=m.conversation_id FROM public.messages m WHERE m.id=r.message_id;
ALTER TABLE public.message_reports ALTER COLUMN reported_content SET NOT NULL,ALTER COLUMN conversation_id SET NOT NULL;
CREATE INDEX message_reports_review_date ON public.message_reports(status,created_at,id);
GRANT UPDATE(status) ON public.message_reports TO authenticated;
CREATE POLICY "Moderators read reported message snapshots" ON public.message_reports FOR SELECT TO authenticated USING((SELECT public.is_moderator()));
CREATE POLICY "Moderators resolve other students message reports" ON public.message_reports FOR UPDATE TO authenticated
USING((SELECT public.is_moderator()) AND reporter_id<>(SELECT auth.uid()) AND reported_sender IS DISTINCT FROM (SELECT auth.uid()))
WITH CHECK((SELECT public.is_moderator()) AND reporter_id<>(SELECT auth.uid()) AND reported_sender IS DISTINCT FROM (SELECT auth.uid()));

CREATE TABLE public.message_suspensions(
 conversation_id uuid PRIMARY KEY REFERENCES public.conversations(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
 report_id uuid REFERENCES public.message_reports(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
 reporter_id uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
 reported_sender uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
 moderator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.message_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.message_suspensions FROM PUBLIC,anon,authenticated;
GRANT SELECT(conversation_id,created_at),DELETE ON public.message_suspensions TO authenticated;
GRANT INSERT(conversation_id,report_id) ON public.message_suspensions TO authenticated;
CREATE POLICY "Participants see their conversation stop" ON public.message_suspensions FOR SELECT TO authenticated
USING((SELECT public.is_moderator()) OR EXISTS(SELECT 1 FROM public.conversations c WHERE c.id=conversation_id AND (SELECT auth.uid()) IN(c.buyer_id,c.seller_id)));
CREATE POLICY "Moderators stop reported conversations" ON public.message_suspensions FOR INSERT TO authenticated
WITH CHECK((SELECT public.is_moderator()) AND EXISTS(SELECT 1 FROM public.message_reports r WHERE r.id=report_id AND r.conversation_id=message_suspensions.conversation_id AND r.status='open' AND r.reporter_id<>(SELECT auth.uid()) AND r.reported_sender IS DISTINCT FROM (SELECT auth.uid())));
CREATE POLICY "Moderators resume other students conversations" ON public.message_suspensions FOR DELETE TO authenticated
USING((SELECT public.is_moderator()) AND reporter_id IS DISTINCT FROM (SELECT auth.uid()) AND reported_sender IS DISTINCT FROM (SELECT auth.uid()));
CREATE POLICY verified_device_required ON public.message_suspensions AS RESTRICTIVE FOR ALL TO authenticated
USING((SELECT private.device_access_allowed())) WITH CHECK((SELECT private.device_access_allowed()));
CREATE POLICY "Moderation stops new messages" ON public.messages AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK(NOT EXISTS(SELECT 1 FROM public.message_suspensions s WHERE s.conversation_id=messages.conversation_id));

CREATE FUNCTION private.prepare_message_report() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_message public.messages%ROWTYPE;
BEGIN
 IF current_user<>'authenticated' THEN RETURN NEW;END IF;
 IF TG_OP='INSERT' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,134));
  IF (SELECT count(*) FROM public.message_reports WHERE reporter_id=auth.uid() AND created_at>now()-interval '5 minutes')>=3 THEN RAISE EXCEPTION 'Please wait before sending more reports' USING ERRCODE='P0001';END IF;
  SELECT * INTO v_message FROM public.messages WHERE id=NEW.message_id;
  IF NOT FOUND OR NEW.reporter_id IS DISTINCT FROM auth.uid() OR v_message.sender_id IS NOT DISTINCT FROM auth.uid() OR v_message.sender_id IS NULL THEN RAISE EXCEPTION 'Only received messages can be reported' USING ERRCODE='42501';END IF;
  NEW.reported_content:=v_message.content;NEW.reported_sender:=v_message.sender_id;NEW.conversation_id:=v_message.conversation_id;
  NEW.status:='open';NEW.reason:=btrim(NEW.reason);NEW.created_at:=clock_timestamp();NEW.reviewed_by:=NULL;NEW.reviewed_at:=NULL;
 ELSE
  IF NOT public.is_moderator() OR OLD.reporter_id=auth.uid() OR OLD.reported_sender=auth.uid() OR OLD.status<>'open' OR NEW.status NOT IN ('dismissed','actioned')
   OR (to_jsonb(NEW)-ARRAY['status','reviewed_by','reviewed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','reviewed_by','reviewed_at']) THEN RAISE EXCEPTION 'Invalid report review' USING ERRCODE='42501';END IF;
  IF NEW.status='actioned' AND NOT EXISTS(SELECT 1 FROM public.message_suspensions s WHERE s.conversation_id=OLD.conversation_id) THEN RAISE EXCEPTION 'Stop the conversation before recording this action' USING ERRCODE='42501';END IF;
  NEW.reviewed_by:=auth.uid();NEW.reviewed_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.prepare_message_report() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prepare_message_report BEFORE INSERT OR UPDATE ON public.message_reports FOR EACH ROW EXECUTE FUNCTION private.prepare_message_report();
CREATE FUNCTION private.prepare_message_suspension() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_report public.message_reports%ROWTYPE;
BEGIN
 SELECT * INTO v_report FROM public.message_reports WHERE id=NEW.report_id FOR UPDATE;
 IF NOT FOUND OR NOT public.is_moderator() OR v_report.status<>'open' OR v_report.conversation_id<>NEW.conversation_id OR auth.uid() IN(v_report.reporter_id,v_report.reported_sender) THEN RAISE EXCEPTION 'Moderator access to another students report required' USING ERRCODE='42501';END IF;
 NEW.reporter_id:=v_report.reporter_id;NEW.reported_sender:=v_report.reported_sender;NEW.moderator_id:=auth.uid();NEW.created_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.prepare_message_suspension() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prepare_message_suspension BEFORE INSERT ON public.message_suspensions FOR EACH ROW EXECUTE FUNCTION private.prepare_message_suspension();
CREATE FUNCTION public.resolve_message_report(p_id uuid,p_action text) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_report public.message_reports%ROWTYPE;
BEGIN
 IF NOT private.device_access_allowed() OR NOT public.is_moderator() OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Moderator access required' USING ERRCODE='42501';END IF;
 IF p_action NOT IN('dismiss','stop') OR p_action IS NULL THEN RAISE EXCEPTION 'Choose dismiss or stop' USING ERRCODE='22023';END IF;
 SELECT * INTO v_report FROM public.message_reports WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR v_report.status<>'open' THEN RETURN false;END IF;
 IF auth.uid() IN(v_report.reporter_id,v_report.reported_sender) THEN RAISE EXCEPTION 'Another moderator must review this report' USING ERRCODE='42501';END IF;
 IF p_action='stop' THEN INSERT INTO public.message_suspensions(conversation_id,report_id) VALUES(v_report.conversation_id,v_report.id) ON CONFLICT(conversation_id) DO NOTHING;END IF;
 UPDATE public.message_reports SET status=CASE WHEN p_action='stop' THEN 'actioned' ELSE 'dismissed' END WHERE id=p_id;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.resolve_message_report(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.resolve_message_report(uuid,text) TO authenticated;
NOTIFY pgrst,'reload schema';
