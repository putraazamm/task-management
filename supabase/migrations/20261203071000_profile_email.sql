-- Show teammates' emails in Settings > Team (copied from auth.users on sign-up).
alter table public.profiles add column email text;

update public.profiles p set email = u.email from auth.users u where u.id = p.id;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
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

-- Email is managed by auth, not editable through the profile.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id <> old.id then
    raise exception 'Profile id cannot change';
  end if;
  -- auth.uid() is set for app/API requests; maintenance SQL (no JWT) may still sync it.
  if new.email is distinct from old.email and (select auth.uid()) is not null then
    raise exception 'Email cannot be changed here';
  end if;
  if new.role <> old.role and not private.is_admin() then
    raise exception 'Only an admin can change roles';
  end if;
  return new;
end;
$$;
