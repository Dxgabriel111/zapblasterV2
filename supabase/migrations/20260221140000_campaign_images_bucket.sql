-- Create storage bucket for campaign images
insert into storage.buckets (id, name, public)
values ('campaign-images', 'campaign-images', true)
on conflict (id) do nothing;

-- Allow authenticated users to upload to campaign-images
create policy "Authenticated users can upload campaign images"
on storage.objects for insert
to authenticated
with check (bucket_id = 'campaign-images');

-- Allow authenticated users to update their uploads
create policy "Authenticated users can update campaign images"
on storage.objects for update
to authenticated
using (bucket_id = 'campaign-images');

-- Allow anyone to view campaign images (needed for Edge Function fetch)
create policy "Public read access for campaign images"
on storage.objects for select
using (bucket_id = 'campaign-images');

-- Allow authenticated users to delete their uploads
create policy "Authenticated users can delete campaign images"
on storage.objects for delete
to authenticated
using (bucket_id = 'campaign-images');
