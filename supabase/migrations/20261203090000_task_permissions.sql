-- Per-person task permissions.
--   Admins: see / create / edit / delete every task.
--   Teammates:
--     * see only tasks assigned to them
--     * create tasks only for themselves
--     * fully edit tasks they created (but not reassign them)
--     * on tasks given by someone else: may move them (status, position,
--       completed_at) but not change any details
--     * delete only tasks they created

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
drop policy "Team can view tasks" on public.tasks;
drop policy "Team can create tasks" on public.tasks;
drop policy "Team can update tasks" on public.tasks;
drop policy "Team can delete tasks" on public.tasks;

create policy "Admins see all tasks; teammates see tasks assigned to them"
  on public.tasks for select to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_member()) and assignee_id = (select auth.uid()))
  );

create policy "Admins create any task; teammates create tasks for themselves"
  on public.tasks for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      (select private.is_member())
      and assignee_id = (select auth.uid())
      and assigner_id = (select auth.uid())
    )
  );

-- Which columns a teammate may change is enforced by guard_task_update below.
create policy "Admins update any task; teammates update their own tasks"
  on public.tasks for update to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_member()) and assignee_id = (select auth.uid()))
  )
  with check (
    (select private.is_admin())
    or ((select private.is_member()) and assignee_id = (select auth.uid()))
  );

create policy "Admins delete any task; teammates delete tasks they created"
  on public.tasks for delete to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_member())
      and assigner_id = (select auth.uid())
      and assignee_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Column-level rule for teammates
-- ---------------------------------------------------------------------------
create function private.guard_task_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  -- System changes (e.g. ON DELETE SET NULL when a member is removed) and admins.
  if uid is null or private.is_admin() then
    return new;
  end if;

  -- A deleted parent detaches its subtasks; allow that.
  if new.parent_id is null and old.parent_id is not null
     and not exists (select 1 from public.tasks where id = old.parent_id) then
    old.parent_id := null;
  end if;

  if old.assigner_id is distinct from uid then
    -- Task given by someone else: only moving it around is allowed.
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

create trigger guard_task_update
  before update on public.tasks
  for each row execute function private.guard_task_update();

-- ---------------------------------------------------------------------------
-- Attachments: stored as <task_id>/<file_id>; readable only by people who can
-- see that task (the subquery runs under the caller's task RLS).
-- ---------------------------------------------------------------------------
create function private.task_folder(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(object_name, '/', 1) ~ '^[0-9a-f-]{36}$'
    then split_part(object_name, '/', 1)::uuid
  end;
$$;
grant execute on function private.task_folder(text) to authenticated;

drop policy "Team can read attachments" on storage.objects;
drop policy "Team can delete attachments" on storage.objects;

create policy "Read attachments of tasks you can see"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments'
    and exists (select 1 from public.tasks t where t.id = private.task_folder(name))
  );

-- Files are uploaded before a new task is saved, so the task may not exist yet.
create policy "Delete attachments of tasks you can see, or not yet saved"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (select private.is_member())
    and (
      exists (select 1 from public.tasks t where t.id = private.task_folder(name))
      or owner_id = (select auth.uid())::text
    )
  );
