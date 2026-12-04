-- Multi-company Taskie.
--   companies ─┬─ departments ─── tasks
--              └─ profiles (company, home department, role admin|member)
--   platform_owners: the Taskie owner(s). They manage companies through the
--   `platform` Edge Function and see only aggregate numbers, never tasks.
-- Every policy is scoped to the caller's company; a suspended company loses access.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (company_id, name)
);
create index departments_company_id_idx on public.departments (company_id);

create table public.platform_owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column company_id uuid references public.companies (id) on delete cascade,
  add column department_id uuid references public.departments (id) on delete set null;
create index profiles_company_id_idx on public.profiles (company_id);
create index profiles_department_id_idx on public.profiles (department_id);

alter table public.tasks
  add column company_id uuid references public.companies (id) on delete cascade,
  -- a department with tasks can't be deleted
  add column department_id uuid references public.departments (id) on delete restrict;
create index tasks_company_id_idx on public.tasks (company_id);
create index tasks_department_id_idx on public.tasks (department_id);

-- ---------------------------------------------------------------------------
-- 2. Move the existing single-company data into the first company
-- ---------------------------------------------------------------------------
do $$
declare
  v_company uuid;
  v_dept uuid;
  v_owner uuid;
begin
  insert into public.companies (name)
  select company from public.org_settings limit 1
  returning id into v_company;

  insert into public.departments (company_id, name)
  select v_company, department from public.org_settings limit 1
  returning id into v_dept;

  update public.profiles set company_id = v_company, department_id = v_dept;
  update public.tasks set company_id = v_company, department_id = v_dept;

  -- The bootstrap admin (first account) becomes the Taskie owner.
  select id into v_owner from public.profiles where role = 'admin' order by created_at limit 1;
  if v_owner is not null then
    insert into public.platform_owners (user_id) values (v_owner);
  end if;
end $$;

alter table public.tasks
  alter column company_id set not null,
  alter column department_id set not null;

drop table public.org_settings;

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
-- Caller's company, only while it is active.
create function private.my_company()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select p.company_id
  from public.profiles p
  join public.companies c on c.id = p.company_id
  where p.id = (select auth.uid()) and c.status = 'active';
$$;

create function private.my_department()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select department_id from public.profiles where id = (select auth.uid());
$$;

create or replace function private.is_member()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.my_company() is not null;
$$;

create or replace function private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.my_company() is not null and exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'
  );
$$;

create function private.is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.platform_owners where user_id = (select auth.uid()));
$$;

grant execute on function private.my_company(), private.my_department(), private.is_owner() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Row-level security
-- ---------------------------------------------------------------------------
-- companies: see and (admins) rename your own; status is owner-only via the Edge Function
alter table public.companies enable row level security;
create policy "Members see their company"
  on public.companies for select to authenticated
  using (id = (select private.my_company()));
create policy "Admins rename their company"
  on public.companies for update to authenticated
  using (id = (select private.my_company()) and (select private.is_admin()))
  with check (id = (select private.my_company()));

-- departments
alter table public.departments enable row level security;
create policy "Members see their company's departments"
  on public.departments for select to authenticated
  using (company_id = (select private.my_company()));
create policy "Admins add departments"
  on public.departments for insert to authenticated
  with check (company_id = (select private.my_company()) and (select private.is_admin()));
create policy "Admins rename departments"
  on public.departments for update to authenticated
  using (company_id = (select private.my_company()) and (select private.is_admin()))
  with check (company_id = (select private.my_company()));
create policy "Admins delete empty departments"
  on public.departments for delete to authenticated
  using (company_id = (select private.my_company()) and (select private.is_admin()));

-- platform_owners: you can only see whether you yourself are an owner
alter table public.platform_owners enable row level security;
create policy "See your own owner status"
  on public.platform_owners for select to authenticated
  using (user_id = (select auth.uid()));

-- profiles
drop policy "Team can view profiles" on public.profiles;
drop policy "Users update own profile; admins update any" on public.profiles;
create policy "Members see people in their company"
  on public.profiles for select to authenticated
  using (company_id = (select private.my_company()) or id = (select auth.uid()));
create policy "Update own profile; admins update their company"
  on public.profiles for update to authenticated
  using (
    company_id = (select private.my_company())
    and (id = (select auth.uid()) or (select private.is_admin()))
  )
  with check (company_id = (select private.my_company()));

-- tasks
drop policy "Team members can view all tasks" on public.tasks;
drop policy "Admins create any task; teammates create tasks for themselves" on public.tasks;
drop policy "Admins update any task; teammates update their own tasks" on public.tasks;
drop policy "Admins delete any task; teammates delete tasks they created" on public.tasks;

create policy "Admins see company tasks; teammates see their department"
  on public.tasks for select to authenticated
  using (
    company_id = (select private.my_company())
    and (
      (select private.is_admin())
      or department_id = (select private.my_department())
      or assignee_id = (select auth.uid())
    )
  );
create policy "Admins create any task; teammates create their own"
  on public.tasks for insert to authenticated
  with check (
    company_id = (select private.my_company())
    and (
      (select private.is_admin())
      or (
        assignee_id = (select auth.uid())
        and assigner_id = (select auth.uid())
        and department_id = (select private.my_department())
      )
    )
  );
create policy "Admins update company tasks; teammates update their own"
  on public.tasks for update to authenticated
  using (
    company_id = (select private.my_company())
    and ((select private.is_admin()) or assignee_id = (select auth.uid()))
  )
  with check (
    company_id = (select private.my_company())
    and ((select private.is_admin()) or assignee_id = (select auth.uid()))
  );
create policy "Admins delete company tasks; teammates delete what they created"
  on public.tasks for delete to authenticated
  using (
    company_id = (select private.my_company())
    and (
      (select private.is_admin())
      or (assigner_id = (select auth.uid()) and assignee_id = (select auth.uid()))
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Triggers
-- ---------------------------------------------------------------------------
-- A task's company always follows its department; people and parents must be in it.
create function private.task_company()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select company_id into new.company_id from public.departments where id = new.department_id;
  if new.company_id is null then
    raise exception 'Unknown department';
  end if;
  if new.assignee_id is not null and not exists (
    select 1 from public.profiles where id = new.assignee_id and company_id = new.company_id
  ) then
    raise exception 'The assignee is not in this company';
  end if;
  if new.parent_id is not null and not exists (
    select 1 from public.tasks where id = new.parent_id and company_id = new.company_id
  ) then
    raise exception 'The parent task is not in this company';
  end if;
  return new;
end;
$$;

create trigger tasks_company
  before insert or update of department_id, assignee_id, parent_id on public.tasks
  for each row execute function private.task_company();

-- Teammates: details of tasks given by others are locked; they can't move tasks across departments.
create or replace function private.guard_task_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null or private.is_admin() then
    return new;
  end if;

  if new.parent_id is null and old.parent_id is not null
     and not exists (select 1 from public.tasks where id = old.parent_id) then
    old.parent_id := null;
  end if;

  if new.department_id is distinct from old.department_id then
    raise exception 'Only an admin can move a task to another department';
  end if;

  if old.assigner_id is distinct from uid then
    if (new.title, new.description, new.assignee_id, new.assigner_id, new.due_at,
        new.priority, new.tags, new.parent_id, new.attachments)
       is distinct from
       (old.title, old.description, old.assignee_id, old.assigner_id, old.due_at,
        old.priority, old.tags, old.parent_id, old.attachments) then
      raise exception 'Only the person who assigned this task can change its details';
    end if;
  elsif new.assigner_id is distinct from old.assigner_id then
    raise exception 'The creator of a task cannot be changed';
  end if;

  return new;
end;
$$;

-- Profiles: company is set by the server; department and role by admins.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    return new; -- server / maintenance
  end if;
  if new.id <> old.id then
    raise exception 'Profile id cannot change';
  end if;
  if new.email is distinct from old.email then
    raise exception 'Email cannot be changed here';
  end if;
  if new.company_id is distinct from old.company_id then
    raise exception 'Company cannot be changed here';
  end if;
  if (new.role <> old.role or new.department_id is distinct from old.department_id)
     and not private.is_admin() then
    raise exception 'Only an admin can change roles or departments';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.departments where id = new.department_id and company_id = new.company_id
  ) then
    raise exception 'That department is not in this company';
  end if;
  return new;
end;
$$;

-- Company status is changed only by the server (owner dashboard).
create function private.guard_company_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and new.status is distinct from old.status then
    raise exception 'Only the Taskie owner can suspend or reactivate a company';
  end if;
  return new;
end;
$$;

create trigger guard_company_update
  before update on public.companies
  for each row execute function private.guard_company_update();

-- New accounts get a profile without a company; the Edge Function that created
-- them assigns company, department and role straight after.
create or replace function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    left(coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      split_part(new.email, '@', 1)
    ), 40),
    new.email
  );
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Realtime
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.companies, public.departments;

-- ---------------------------------------------------------------------------
-- 7. Owner dashboard numbers (server only; no task contents)
-- ---------------------------------------------------------------------------
create function public.platform_company_usage()
returns table (
  company_id uuid,
  name text,
  status text,
  created_at timestamptz,
  departments bigint,
  members bigint,
  admins jsonb,
  tasks bigint,
  files bigint,
  file_bytes bigint,
  data_bytes bigint
)
language sql stable security invoker set search_path = ''
as $$
  select
    c.id, c.name, c.status, c.created_at,
    (select count(*) from public.departments d where d.company_id = c.id),
    (select count(*) from public.profiles p where p.company_id = c.id),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', p.email) order by p.created_at)
      from public.profiles p where p.company_id = c.id and p.role = 'admin'
    ), '[]'::jsonb),
    (select count(*) from public.tasks t where t.company_id = c.id),
    (select count(*) from storage.objects o
       join public.tasks t on t.id::text = split_part(o.name, '/', 1)
       where o.bucket_id = 'attachments' and t.company_id = c.id),
    (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o
       join public.tasks t on t.id::text = split_part(o.name, '/', 1)
       where o.bucket_id = 'attachments' and t.company_id = c.id)::bigint,
    ((select coalesce(sum(pg_column_size(t.*)), 0) from public.tasks t where t.company_id = c.id)
     + (select coalesce(sum(pg_column_size(p.*)), 0) from public.profiles p where p.company_id = c.id))::bigint
  from public.companies c
  order by c.created_at;
$$;

revoke execute on function public.platform_company_usage() from public, anon, authenticated;
grant execute on function public.platform_company_usage() to service_role;
