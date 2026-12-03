-- Enforce invite-only sign-up in the database, independent of the Auth
-- "Allow new users to sign up" toggle:
--  * the very first account becomes the admin (bootstrap)
--  * after that, only accounts created by the manage-members Edge Function
--    (app_metadata.invited = true, which only the service role can set) are allowed
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_user boolean := not exists (select 1 from public.profiles);
begin
  if not first_user and coalesce((new.raw_app_meta_data ->> 'invited')::boolean, false) is not true then
    raise exception 'Sign-ups are invite-only. Ask an admin to add you.';
  end if;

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
