-- Grants cleanup (#38).

REVOKE MAINTAIN, REFERENCES, TRIGGER, TRUNCATE
    ON public.categories,
       public.conversation_participants,
       public.conversations,
       public.listing_photos,
       public.listings,
       public.messages,
       public.profiles,
       public.reports,
       public.reviews,
       public.saved_items,
       public.student_verifications,
       public.transactions
    FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM anon, authenticated;