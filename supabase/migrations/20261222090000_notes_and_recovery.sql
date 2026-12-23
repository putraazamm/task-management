-- ===========================================================================
-- Notes: Easel-style canvases. Private to their owner, or shared with the
-- owner's department to view or to edit together.
-- ===========================================================================
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  department_id uuid references public.departments (id) on delete set null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Untitled' check (char_length(title) <= 120),
  sharing text not null default 'private' check (sharing in ('private', 'view', 'edit')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_company_idx on public.notes (company_id, department_id);
create index notes_owner_idx on public.notes (owner_id);

create table public.note_items (
  id uuid primary key,
  note_id uuid not null references public.notes (id) on delete cascade,
  kind text not null check (kind in ('text', 'sticky', 'image', 'pen', 'shape', 'arrow', 'table')),
  x double precision not null default 0,
  y double precision not null default 0,
  w double precision not null default 0,
  h double precision not null default 0,
  z double precision not null default 0,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create index note_items_note_idx on public.note_items (note_id);

-- Who can see / change a canvas
create function private.can_view_note(nid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.notes n
    where n.id = nid
      and n.company_id = (select private.my_company())
      and (
        n.owner_id = (select auth.uid())
        or (n.sharing <> 'private' and (n.department_id = (select private.my_department()) or (select private.is_admin())))
      )
  );
$$;

create function private.can_edit_note(nid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.notes n
    where n.id = nid
      and n.company_id = (select private.my_company())
      and (
        n.owner_id = (select auth.uid())
        or (n.sharing = 'edit' and (n.department_id = (select private.my_department()) or (select private.is_admin())))
      )
  );
$$;

-- Storage paths are "<note id>/<file>"; anything else is refused.
create function private.note_of_path(path text)
returns uuid
language sql immutable set search_path = ''
as $$
  select case
    when split_part(path, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(path, '/', 1)::uuid
  end;
$$;

grant execute on function private.can_view_note(uuid), private.can_edit_note(uuid), private.note_of_path(text) to authenticated;

-- A new canvas belongs to its creator's company and department.
create function private.note_defaults()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.owner_id := (select auth.uid());
  new.company_id := (select private.my_company());
  if new.company_id is null then
    raise exception 'Not a member of an active company';
  end if;
  if new.department_id is null or not exists (
    select 1 from public.departments where id = new.department_id and company_id = new.company_id
  ) then
    new.department_id := (select private.my_department());
  end if;
  return new;
end;
$$;
create trigger notes_defaults before insert on public.notes
  for each row execute function private.note_defaults();

-- Owner and company never change; only the owner renames or reshares (RLS).
create function private.guard_note_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.owner_id := old.owner_id;
  new.company_id := old.company_id;
  new.created_at := old.created_at;
  return new;
end;
$$;
create trigger notes_guard before update on public.notes
  for each row execute function private.guard_note_update();

-- Items: stamp who changed them, and bump the canvas's "edited" time.
create function private.note_item_touch()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.notes set updated_at = now() where id = old.note_id;
    return old;
  end if;
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.note_id := old.note_id;
  end if;
  update public.notes set updated_at = now() where id = new.note_id;
  return new;
end;
$$;
create trigger note_items_touch_write before insert or update on public.note_items
  for each row execute function private.note_item_touch();
create trigger note_items_touch_delete after delete on public.note_items
  for each row execute function private.note_item_touch();

alter table public.notes enable row level security;
create policy "See your canvases and ones shared with you"
  on public.notes for select to authenticated
  using ((select private.can_view_note(id)));
create policy "Members create canvases"
  on public.notes for insert to authenticated
  with check ((select private.is_member()));
create policy "Owners rename and reshare"
  on public.notes for update to authenticated
  using (owner_id = (select auth.uid()) and company_id = (select private.my_company()))
  with check (owner_id = (select auth.uid()));
create policy "Owners delete"
  on public.notes for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.note_items enable row level security;
create policy "See items of canvases you can see"
  on public.note_items for select to authenticated
  using ((select private.can_view_note(note_id)));
create policy "Add items where you can edit"
  on public.note_items for insert to authenticated
  with check ((select private.can_edit_note(note_id)));
create policy "Change items where you can edit"
  on public.note_items for update to authenticated
  using ((select private.can_edit_note(note_id)))
  with check ((select private.can_edit_note(note_id)));
create policy "Remove items where you can edit"
  on public.note_items for delete to authenticated
  using ((select private.can_edit_note(note_id)));

-- Live updates for shared canvases (deletes need the full old row to match the note filter)
alter table public.note_items replica identity full;
alter publication supabase_realtime add table public.notes, public.note_items;

-- Images on canvases: private bucket, same rules as the canvas
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('note-images', 'note-images', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy "Read images of canvases you can see"
  on storage.objects for select to authenticated
  using (bucket_id = 'note-images' and (select private.can_view_note(private.note_of_path(name))));
create policy "Add images where you can edit"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'note-images' and (select private.can_edit_note(private.note_of_path(name))));
create policy "Remove images where you can edit"
  on storage.objects for delete to authenticated
  using (bucket_id = 'note-images' and (select private.can_edit_note(private.note_of_path(name))));

-- ===========================================================================
-- Owner recovery codes: one-time codes that reset the Taskie owner's password
-- without email. Only SHA-256 hashes are stored. Used by the owner-recovery
-- Edge Function (service role only).
-- ===========================================================================
create table private.owner_recovery_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table private.owner_recovery_attempts (
  email text not null,
  at timestamptz not null default now()
);
create index owner_recovery_attempts_idx on private.owner_recovery_attempts (email, at);

create function public.set_owner_recovery_codes(p_user uuid, p_hashes text[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.platform_owners where user_id = p_user) then
    raise exception 'Not an owner';
  end if;
  delete from private.owner_recovery_codes where user_id = p_user;
  insert into private.owner_recovery_codes (user_id, code_hash)
  select p_user, h from unnest(p_hashes) as h;
end;
$$;

create function public.owner_recovery_status(p_user uuid)
returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object(
    'left', count(*) filter (where used_at is null),
    'total', count(*),
    'created_at', max(created_at)
  )
  from private.owner_recovery_codes where user_id = p_user;
$$;

-- Returns the owner's user id when the code is right (and uses it up); null otherwise.
-- At most 5 tries per email per hour.
create function public.redeem_owner_recovery(p_email text, p_hash text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid;
  code_id bigint;
  tries int;
begin
  select count(*) into tries from private.owner_recovery_attempts
    where email = lower(p_email) and at > now() - interval '1 hour';
  if tries >= 5 then
    raise exception 'Too many tries. Wait an hour and try again.';
  end if;
  insert into private.owner_recovery_attempts (email) values (lower(p_email));

  select u.id into uid
  from auth.users u join public.platform_owners o on o.user_id = u.id
  where lower(u.email) = lower(p_email);
  if uid is null then
    return null;
  end if;

  select id into code_id from private.owner_recovery_codes
    where user_id = uid and code_hash = p_hash and used_at is null
    limit 1;
  if code_id is null then
    return null;
  end if;
  update private.owner_recovery_codes set used_at = now() where id = code_id;
  return uid;
end;
$$;

revoke all on function public.set_owner_recovery_codes(uuid, text[]) from public, anon, authenticated;
revoke all on function public.owner_recovery_status(uuid) from public, anon, authenticated;
revoke all on function public.redeem_owner_recovery(text, text) from public, anon, authenticated;
grant execute on function public.set_owner_recovery_codes(uuid, text[]) to service_role;
grant execute on function public.owner_recovery_status(uuid) to service_role;
grant execute on function public.redeem_owner_recovery(text, text) to service_role;
