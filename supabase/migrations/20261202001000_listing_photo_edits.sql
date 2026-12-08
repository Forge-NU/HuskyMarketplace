-- Owners withdraw available listings before editing. Approval still belongs to moderation.
GRANT UPDATE(status) ON public.listings TO authenticated;
CREATE POLICY "Owners withdraw their available listings" ON public.listings FOR UPDATE TO authenticated
USING(seller_id=(SELECT auth.uid()) AND status='approved' AND is_available=true)
WITH CHECK(seller_id=(SELECT auth.uid()) AND status='draft');
-- Row locks used by photo operations also need an UPDATE policy on drafts.
CREATE POLICY "Owners lock their private drafts" ON public.listings FOR UPDATE TO authenticated
USING(seller_id=(SELECT auth.uid()) AND status='draft')
WITH CHECK(seller_id=(SELECT auth.uid()) AND status='draft');
-- RLS combines permissive policies, so validate the old and new owner states together.
CREATE FUNCTION private.check_listing_owner_transition() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user='authenticated' AND OLD.seller_id=auth.uid() THEN
  IF (
   (OLD.status='draft' AND NEW.status='draft' AND NEW.is_available IS NOT DISTINCT FROM OLD.is_available)
   OR (OLD.status='approved' AND OLD.is_available=true AND (
    (NEW.status='draft' AND NEW.is_available IS NOT DISTINCT FROM OLD.is_available)
    OR (NEW.status='sold' AND NEW.is_available=false)
   ))
  ) IS NOT TRUE OR (to_jsonb(NEW)-ARRAY['status','is_available','updated_at','search_vector']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','is_available','updated_at','search_vector']) THEN
   RAISE EXCEPTION 'Only an available approved listing can be withdrawn or marked sold' USING ERRCODE='42501';
  END IF;
  NEW.updated_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.check_listing_owner_transition() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_listing_owner_transition BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION private.check_listing_owner_transition();

GRANT DELETE ON public.listing_photos TO authenticated;
CREATE POLICY "Owners remove photos from private drafts" ON public.listing_photos FOR DELETE TO authenticated
USING(EXISTS(SELECT 1 FROM public.listings l WHERE l.id=listing_id AND l.seller_id=(SELECT auth.uid()) AND l.status='draft'));
CREATE FUNCTION private.lock_listing_photo_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_owner uuid;v_status text;
BEGIN
 SELECT seller_id,status INTO v_owner,v_status FROM public.listings WHERE id=OLD.listing_id FOR UPDATE;
 IF auth.uid() IS NULL OR v_owner IS DISTINCT FROM auth.uid() OR v_status IS DISTINCT FROM 'draft' OR NOT private.device_access_allowed() THEN
  RAISE EXCEPTION 'Only your verified private draft photos can be removed' USING ERRCODE='42501';
 END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.lock_listing_photo_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lock_listing_photo_change BEFORE DELETE ON public.listing_photos FOR EACH ROW WHEN(current_user='authenticated') EXECUTE FUNCTION private.lock_listing_photo_change();

-- A failed attach can leave an uploaded file without photo metadata. Its owner
-- still needs SELECT to remove it through the Storage API while the listing is a draft.
CREATE POLICY "Owners read files in their private draft folders" ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='listing-photos' AND (storage.foldername(name))[1]=(SELECT auth.uid()::text)
 AND EXISTS(SELECT 1 FROM public.listings l WHERE l.id::text=(storage.foldername(objects.name))[2] AND l.seller_id=(SELECT auth.uid()) AND l.status='draft'));

-- Serialize file writes with submit_listing's parent-row lock. The Storage API
-- remains responsible for uploading/deleting the file bytes and object metadata.
CREATE FUNCTION private.lock_listing_storage_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_name text;v_bucket text;v_owner uuid;v_status text;
BEGIN
 IF TG_OP='DELETE' THEN v_name:=OLD.name;v_bucket:=OLD.bucket_id;ELSE v_name:=NEW.name;v_bucket:=NEW.bucket_id;END IF;
 IF v_bucket='listing-photos' AND current_user='authenticated' THEN
  SELECT seller_id,status INTO v_owner,v_status FROM public.listings WHERE id::text=(storage.foldername(v_name))[2] FOR UPDATE;
  IF TG_OP='DELETE' AND v_owner IS NULL AND (storage.foldername(v_name))[1]=auth.uid()::text AND private.device_access_allowed() THEN RETURN OLD;END IF;
  IF v_owner IS DISTINCT FROM auth.uid() OR v_status IS DISTINCT FROM 'draft' OR (storage.foldername(v_name))[1] IS DISTINCT FROM auth.uid()::text OR NOT private.device_access_allowed() THEN
   RAISE EXCEPTION 'Photo changes require your verified private draft' USING ERRCODE='42501';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.lock_listing_storage_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER lock_listing_storage_change BEFORE INSERT OR DELETE ON storage.objects FOR EACH ROW EXECUTE FUNCTION private.lock_listing_storage_change();
NOTIFY pgrst,'reload schema';

-- Deleted listings no longer have a row to authorize file cleanup. The caller
-- can remove only their own folder after its listing is gone, never a live photo.
CREATE POLICY "Owners read their orphan listing files" ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='listing-photos' AND (storage.foldername(name))[1]=(SELECT auth.uid()::text)
 AND NOT EXISTS(SELECT 1 FROM public.listings l WHERE l.id::text=(storage.foldername(objects.name))[2]));
CREATE POLICY "Owners remove their orphan listing files" ON storage.objects FOR DELETE TO authenticated
USING(bucket_id='listing-photos' AND (storage.foldername(name))[1]=(SELECT auth.uid()::text)
 AND NOT EXISTS(SELECT 1 FROM public.listings l WHERE l.id::text=(storage.foldername(objects.name))[2]));
