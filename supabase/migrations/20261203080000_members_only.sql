-- Access requires an active team profile, not just a valid login token.
-- When an admin removes a teammate their profile is deleted, so access ends
-- immediately even though their last access token is valid for up to an hour.
create function private.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()));
$$;
grant execute on function private.is_member() to authenticated;

-- profiles
drop policy "Team can view profiles" on public.profiles;
create policy "Team can view profiles"
  on public.profiles for select to authenticated
  using ((select private.is_member()));

-- org settings
drop policy "Team can view org settings" on public.org_settings;
create policy "Team can view org settings"
  on public.org_settings for select to authenticated
  using ((select private.is_member()));

-- tasks
drop policy "Team can view tasks" on public.tasks;
drop policy "Team can create tasks" on public.tasks;
drop policy "Team can update tasks" on public.tasks;
drop policy "Team can delete tasks" on public.tasks;
create policy "Team can view tasks"
  on public.tasks for select to authenticated using ((select private.is_member()));
create policy "Team can create tasks"
  on public.tasks for insert to authenticated with check ((select private.is_member()));
create policy "Team can update tasks"
  on public.tasks for update to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));
create policy "Team can delete tasks"
  on public.tasks for delete to authenticated using ((select private.is_member()));

-- attachments
drop policy "Team can read attachments" on storage.objects;
drop policy "Team can upload attachments" on storage.objects;
drop policy "Team can delete attachments" on storage.objects;
create policy "Team can read attachments"
  on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (select private.is_member()));
create policy "Team can upload attachments"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (select private.is_member()));
create policy "Team can delete attachments"
  on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (select private.is_member()));
