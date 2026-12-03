-- Fix: Supabase Auth inserts the user row first and sets app_metadata in a
-- later statement of the same transaction, so checking `invited` on INSERT
-- rejected legitimate invites. Check at COMMIT instead (deferred constraint
-- trigger), reading the row's final state.

-- Profile creation only (no check here).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_user boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, name, email, role)
  values (
    new.id,
    left(coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      split_part(new.email, '@', 1)
    ), 40),
    new.email,
    case when first_user then 'admin' else 'member' end
  );
  return new;
end;
$$;

create function private.enforce_invite_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invited boolean;
begin
  -- Re-read the row: NEW is the row as it was at INSERT time.
  select coalesce((raw_app_meta_data ->> 'invited')::boolean, false)
    into invited
    from auth.users where id = new.id;

  -- The very first account (bootstrap admin) is allowed.
  if invited is not true and exists (select 1 from public.profiles where id <> new.id) then
    raise exception 'Sign-ups are invite-only. Ask an admin to add you.';
  end if;
  return null;
end;
$$;

create constraint trigger enforce_invite_only
  after insert on auth.users
  deferrable initially deferred
  for each row execute function private.enforce_invite_only();
