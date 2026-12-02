-- A waiting INSERT keeps its original RLS snapshot. Recheck interest after
-- acquiring the post lock so a completed withdrawal cannot leave an assignment.
CREATE OR REPLACE FUNCTION private.lock_moving_assignment()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_post public.moving_posts%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(OLD.post_id::text,132));
    RETURN OLD;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.post_id::text,132));
  IF current_user = 'authenticated' THEN
    SELECT * INTO v_post FROM public.moving_posts WHERE id = NEW.post_id;
    IF NOT FOUND OR v_post.owner_id IS DISTINCT FROM auth.uid()
      OR NEW.owner_id IS DISTINCT FROM v_post.owner_id
      OR v_post.moderation_state <> 'approved' OR v_post.job_state <> 'open'
      OR NOT EXISTS (SELECT 1 FROM public.moving_interests
        WHERE post_id = NEW.post_id AND user_id = NEW.user_id AND state = 'interested') THEN
      RAISE EXCEPTION 'The post or interest changed. Refresh before choosing someone.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
