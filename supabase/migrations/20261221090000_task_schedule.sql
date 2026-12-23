-- Schedule (Gantt) dates. A task is on the schedule when both are set.
alter table public.tasks
  add column if not exists start_on date,
  add column if not exists end_on date;

alter table public.tasks
  drop constraint if exists tasks_schedule_valid;
alter table public.tasks
  add constraint tasks_schedule_valid check (
    (start_on is null and end_on is null)
    or (start_on is not null and end_on is not null and end_on >= start_on)
  );

-- Schedule dates are task details: like the due date, only the person who
-- assigned the task (or an admin) can change them. Teammates can still move
-- the task between columns.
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
        new.priority, new.tags, new.parent_id, new.attachments, new.start_on, new.end_on)
       is distinct from
       (old.title, old.description, old.assignee_id, old.assigner_id, old.due_at,
        old.priority, old.tags, old.parent_id, old.attachments, old.start_on, old.end_on) then
      raise exception 'Only the person who assigned this task can change its details';
    end if;
  elsif new.assigner_id is distinct from old.assigner_id then
    raise exception 'The creator of a task cannot be changed';
  end if;

  return new;
end;
$$;
