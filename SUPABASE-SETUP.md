# Supabase Storage for voice notes, photos and files

1. supabase.com -> New project (free plan is fine).
2. Storage -> New bucket -> name `chat-media`, turn **Public bucket** ON, set file size limit to 15 MB.
3. SQL Editor -> run:

```sql
create policy "hermes anon upload"
on storage.objects for insert to anon
with check (bucket_id = 'chat-media');
```

4. Project Settings -> API: copy the **Project URL** and the **anon public** key into `public/supabase-config.js`.
   (Never use the service_role key in this file.)
5. Commit, let Vercel redeploy, refresh Hermes twice.

Notes: uploads need no Firebase Storage plan. Files are readable by anyone who has the (unguessable) link; there is no
list or delete permission for anonymous users. For stricter control later, uploads can be moved behind a signed-URL API.
