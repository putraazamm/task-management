-- Whole-project totals for the owner dashboard (server only).
create function public.platform_totals()
returns table (file_bytes bigint, files bigint, database_bytes bigint)
language sql stable security invoker set search_path = ''
as $$
  select
    (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects where bucket_id = 'attachments')::bigint,
    (select count(*) from storage.objects where bucket_id = 'attachments'),
    pg_database_size(current_database());
$$;

revoke execute on function public.platform_totals() from public, anon, authenticated;
grant execute on function public.platform_totals() to service_role;
