-- Task board: profiles, organization settings, tasks, attachments storage.
-- Invite-only: accounts are created by admins (Edge Function `create-member`),
-- public sign-ups are disabled in Auth settings.

-- ---------------------------------------------------------------------------
-- Private helpers (not exposed through the API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Profiles: one per auth user
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  role text not null default 'member' check (role in ('admin', 'member')),
  -- small JPEG data URL (256x256), kept in the row for simplicity
  avatar text check (avatar is null or char_length(avatar) < 300000),
  created_at timestamptz not null default now()
);

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'
  );
$$;
grant execute on function private.is_admin() to authenticated;

-- Every new auth user gets a profile. Everyone starts as a member;
-- the first admin is promoted manually.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    left(coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      split_part(new.email, '@', 1)
    ), 40)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Only admins may change roles (RLS can't restrict individual columns).
create function private.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id <> old.id then
    raise exception 'Profile id cannot change';
  end if;
  if new.role <> old.role and not private.is_admin() then
    raise exception 'Only an admin can change roles';
  end if;
  return new;
end;
$$;

create trigger guard_profile_update
  before update on public.profiles
  for each row execute function private.guard_profile_update();

alter table public.profiles enable row level security;

create policy "Team can view profiles"
  on public.profiles for select to authenticated
  using (true);

create policy "Users update own profile; admins update any"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Organization settings: a single row, editable by admins only
-- ---------------------------------------------------------------------------
create table public.org_settings (
  id boolean primary key default true check (id),
  company text not null check (char_length(company) between 1 and 80),
  department text not null check (char_length(department) between 1 and 80),
  updated_at timestamptz not null default now()
);

insert into public.org_settings (company, department)
values ('KDH Global Sports Group', 'IT Department Team');

alter table public.org_settings enable row level security;

create policy "Team can view org settings"
  on public.org_settings for select to authenticated
  using (true);

create policy "Admins update org settings"
  on public.org_settings for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 300),
  description text check (description is null or char_length(description) <= 10000),
  status text not null default 'backlog'
    check (status in ('backlog', 'todo', 'in_progress', 'review', 'done')),
  -- order within the column
  position double precision not null default 0,
  assignee_id uuid references public.profiles (id) on delete set null,
  assigner_id uuid references public.profiles (id) on delete set null
    default auth.uid(),
  due_at timestamptz,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  -- [{ "label": "IT", "color": "cyan" }]
  tags jsonb not null default '[]'::jsonb check (jsonb_typeof(tags) = 'array'),
  parent_id uuid references public.tasks (id) on delete set null,
  -- [{ "id": "...", "name": "a.png", "size": 123, "type": "image/png" }]
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index tasks_status_position_idx on public.tasks (status, position);
create index tasks_parent_id_idx on public.tasks (parent_id);
create index tasks_assignee_id_idx on public.tasks (assignee_id);
create index tasks_assigner_id_idx on public.tasks (assigner_id);

create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger tasks_touch_updated_at
  before update on public.tasks
  for each row execute function private.touch_updated_at();

alter table public.tasks enable row level security;

-- The whole team collaborates on one board.
create policy "Team can view tasks"
  on public.tasks for select to authenticated using (true);
create policy "Team can create tasks"
  on public.tasks for insert to authenticated with check (true);
create policy "Team can update tasks"
  on public.tasks for update to authenticated using (true) with check (true);
create policy "Team can delete tasks"
  on public.tasks for delete to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Realtime: everyone sees moves and edits live
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.tasks, public.profiles, public.org_settings;

-- ---------------------------------------------------------------------------
-- Attachments: private bucket, team members only
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 20971520); -- 20 MB

create policy "Team can read attachments"
  on storage.objects for select to authenticated
  using (bucket_id = 'attachments');
create policy "Team can upload attachments"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments');
create policy "Team can delete attachments"
  on storage.objects for delete to authenticated
  using (bucket_id = 'attachments');
